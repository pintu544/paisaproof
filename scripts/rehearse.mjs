import assert from "node:assert/strict";
import { applyRun, approveCase, buildExportPacket, canExport, evidenceGroups } from "../lib/cases.ts";
import { runClose } from "../lib/engine.ts";
import { demoFeeAuthorization, loadFixture } from "../lib/fixtures.ts";

function step(label, action) {
  try {
    const result = action();
    console.log(`PASS  ${label}`);
    return result;
  } catch (error) {
    console.error(`FAIL  ${label}`);
    throw error;
  }
}

function checkSummary({ summary }, actionable, clear, review, actionableTotalPaise) {
  const { elapsedMs, ...counts } = summary;
  assert.deepEqual(counts, { actionable, clear, review, actionableTotalPaise });
}

function rehearse() {
  const fixture = step("Load demo fixture", () => {
    const fixture = loadFixture();
    assert.equal(fixture.batches.length, 10);
    return fixture;
  });

  const before = step("Run close (3 actionable, 5 clear, 2 review, 245000 paise)", () => {
    const run = runClose(fixture);
    checkSummary(run, 3, 5, 2, 245_000);
    return run;
  });

  step("Open B07 proof and expand both 95000-paise refund deductions", () => {
    const proof = before.proofs.find(({ batchId }) => batchId === "B07");
    assert.equal(proof?.status, "actionable");
    assert.equal(proof.reasonCode, "repeated refund deduction");
    const groups = evidenceGroups(proof, fixture);
    const deductions = groups.find(({ label }) => label === "Settlement deductions")?.rows.filter((row) => row.kind === "refund");
    assert.equal(deductions?.length, 2);
    assert.notEqual(deductions[0].sourceRowId, deductions[1].sourceRowId);
    assert.ok(deductions[0].refundId);
    assert.equal(deductions[0].refundId, deductions[1].refundId);
    assert.deepEqual(deductions.map(({ amountPaise }) => amountPaise), [95_000, 95_000]);
    const authorizations = groups.find(({ label }) => label === "Refund authorizations")?.rows;
    assert.equal(authorizations?.length, 1);
    assert.equal(authorizations[0].refundId, deductions[0].refundId);
  });

  step("Open B10 proof (review for ambiguous bank match)", () => {
    const proof = before.proofs.find(({ batchId }) => batchId === "B10");
    assert.equal(proof?.status, "review");
    assert.equal(proof.reasonCode, "ambiguous bank match");
    assert.equal(proof.bankPaise, null);
  });

  const updatedFixture = step("Apply the B08 demo fee authorization", () => ({
    ...fixture,
    feeAuthorizations: [...fixture.feeAuthorizations, { ...demoFeeAuthorization }],
  }));

  const after = step("Run close (2 actionable, 6 clear, 2 review, 215000 paise; B08 clear)", () => {
    const run = runClose(updatedFixture);
    checkSummary(run, 2, 6, 2, 215_000);
    assert.equal(run.proofs.find(({ batchId }) => batchId === "B08")?.status, "clear");
    return run;
  });

  const drafts = step("Create or reuse drafts for B06 and B07", () => {
    const initial = applyRun(before.proofs, [], fixture).cases;
    const { cases } = applyRun(after.proofs, initial, updatedFixture);
    assert.deepEqual(cases.map(({ batchId }) => batchId), ["B06", "B07"]);
    assert.deepEqual(cases, initial.filter(({ batchId }) => batchId !== "B08"));
    assert.ok(cases.every(({ status }) => status === "draft"));
    return cases;
  });

  const approved = step("Approve the B07 case", () => {
    const draft = drafts.find(({ batchId }) => batchId === "B07");
    const cases = approveCase(drafts, draft.id);
    assert.equal(cases.find(({ id }) => id === draft.id)?.status, "approved");
    return cases;
  });

  step("Build B07 export packet with UTR, reason, formulas, row IDs, and source values", () => {
    const proof = after.proofs.find(({ batchId }) => batchId === "B07");
    const supportCase = approved.find(({ batchId }) => batchId === "B07");
    assert.deepEqual(canExport(supportCase, proof, updatedFixture), { ok: true });
    const lines = buildExportPacket(supportCase, proof, updatedFixture).split("\n");
    const batch = updatedFixture.batches.find(({ batchId }) => batchId === "B07");
    for (const line of [
      "Batch: B07",
      `Settlement UTR: ${batch.settlementUtr}`,
      "Reason: repeated refund deduction",
      ...proof.calculationSteps,
      `Evidence row IDs: ${proof.evidenceRowIds.join(", ")}`,
    ]) {
      assert.ok(lines.includes(line), line);
    }
    for (const { rows } of evidenceGroups(proof, updatedFixture)) {
      for (const row of rows) assert.ok(lines.includes(JSON.stringify(row)), row.sourceRowId);
    }
  });

  step("Rerun unchanged and verify case IDs and approval are preserved", () => {
    const { cases } = applyRun(runClose(updatedFixture).proofs, approved, updatedFixture);
    assert.deepEqual(cases.map(({ id }) => id), approved.map(({ id }) => id));
    assert.equal(new Set(cases.map(({ id }) => id)).size, cases.length);
    assert.equal(cases.find(({ batchId }) => batchId === "B07")?.status, "approved");
  });
}

try {
  rehearse();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
