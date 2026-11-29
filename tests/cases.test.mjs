import assert from "node:assert/strict";
import test from "node:test";
import { applyRun, approveCase, buildExportPacket, canExport, createOrReuseDrafts } from "../lib/cases.ts";
import { runClose } from "../lib/engine.ts";
import { demoFeeAuthorization, loadFixture } from "../lib/fixtures.ts";

test("unchanged reruns reuse cases in discrepancy order and preserve approval", () => {
  const fixture = loadFixture();
  const { proofs } = runClose(fixture);
  const drafts = createOrReuseDrafts(proofs, [], fixture);
  assert.deepEqual(drafts.map(({ batchId }) => batchId), ["B06", "B07", "B08"]);
  const approved = approveCase(drafts, drafts[0].id);
  const rerun = applyRun(runClose(fixture).proofs, approved, fixture);
  assert.deepEqual(rerun.cases, approved);
  assert.equal(new Set(rerun.cases.map(({ id }) => id)).size, 3);
  assert.equal(rerun.cases[0].status, "approved");
  assert.equal(drafts[0].status, "draft");
  assert.deepEqual(approveCase(approved, approved[0].id), approved);
});

test("B07 requires approval and exports its refund deductions and their authorization", () => {
  const fixture = loadFixture();
  const { proofs } = runClose(fixture);
  const proof = proofs.find(({ batchId }) => batchId === "B07");
  const drafts = createOrReuseDrafts(proofs, [], fixture);
  const draft = drafts.find(({ batchId }) => batchId === "B07");
  assert.match(canExport(draft, proof, fixture).reason, /approve/i);
  const approved = approveCase(drafts, draft.id).find(({ id }) => id === draft.id);
  assert.deepEqual(canExport(approved, proof, fixture), { ok: true });
  const packet = buildExportPacket(approved, proof, fixture);
  assert.match(packet, /Please investigate settlement batch B07/);
  assert.match(packet, /Settlement UTR: 629330000007/);
  assert.match(packet, /Reason: repeated refund deduction/);
  assert.ok(packet.includes(`Expected to bank (paise) = expected ${proof.expectedPaise} - bank ${proof.bankPaise} = 95000`));
  for (const id of proof.evidenceRowIds) assert.ok(packet.includes(id), id);
  for (const row of [...fixture.deductions.filter(({ batchId }) => batchId === "B07"),
    fixture.refundAuthorizations.find(({ sourceRowId }) => sourceRowId === "refund-auth-B07")]) {
    assert.ok(packet.includes(JSON.stringify(row)), row.sourceRowId);
  }
  const exported = { ...approved, status: "exported" };
  assert.match(canExport(exported, proof, fixture).reason, /already been exported/);
  assert.deepEqual(approveCase([exported], exported.id), [exported]);
});

test("a changed bank amount invalidates approval and preserves the earlier export", () => {
  const fixture = loadFixture();
  const { proofs } = runClose(fixture);
  const drafts = createOrReuseDrafts(proofs, [], fixture);
  const previous = drafts.find(({ batchId }) => batchId === "B06");
  const approved = approveCase(drafts, previous.id);
  const approvedB06 = approved.find(({ id }) => id === previous.id);
  const exported = { ...approvedB06, status: "exported" };
  const bank = fixture.bankCredits.find(({ sourceRowId }) => sourceRowId === "credit-B06-01");
  bank.amountPaise -= 100;

  const changed = runClose(fixture).proofs;
  const changedProof = changed.find(({ batchId }) => batchId === "B06");
  assert.match(canExport(approvedB06, changedProof, fixture).reason, /proof has changed/);
  const invalidated = applyRun(changed, approved, fixture);
  assert.equal(invalidated.cases.some(({ id }) => id === previous.id), false);
  const result = applyRun(changed, [exported, ...drafts.filter(({ id }) => id !== previous.id)], fixture);
  assert.deepEqual(result.exportHistory, [exported]);
  assert.equal(result.cases.some(({ id }) => id === exported.id), false);
  const replacement = result.cases.find(({ batchId }) => batchId === "B06");
  assert.equal(replacement.status, "draft");
  assert.equal(replacement.discrepancyPaise, 120100);
});

test("B08 leaves the case queue when its demo authorization clears the batch", () => {
  const fixture = loadFixture();
  const before = runClose(fixture);
  const drafts = createOrReuseDrafts(before.proofs, [], fixture);
  const draft = drafts.find(({ batchId }) => batchId === "B08");
  const cases = approveCase(drafts, draft.id);
  fixture.feeAuthorizations.push(demoFeeAuthorization);
  const after = runClose(fixture);
  assert.equal(after.proofs.find(({ batchId }) => batchId === "B08").status, "clear");
  assert.deepEqual(applyRun(after.proofs, cases, fixture).cases, drafts.filter(({ id }) => id !== draft.id));
});
