import assert from "node:assert/strict";
import test from "node:test";
import { fingerprintProof, runClose } from "../lib/engine.ts";
import { demoFeeAuthorization, loadFixture } from "../lib/fixtures.ts";

function proofFor(result, batchId) {
  const proof = result.proofs.find((row) => row.batchId === batchId);
  assert.ok(proof, `Missing proof for ${batchId}`);
  return proof;
}

function counts({ summary: { elapsedMs, ...counts } }) {
  assert.ok(Number.isFinite(elapsedMs) && elapsedMs >= 0);
  return counts;
}

test("seeded close produces three supported cases and counts each end-to-end gap once", () => {
  const result = runClose(loadFixture());
  assert.deepEqual(counts(result), { actionable: 3, clear: 5, review: 2, actionableTotalPaise: 245000 });
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.proofs.filter((proof) => proof.status === "actionable").map((proof) => [
    proof.batchId, proof.merchantToPaytmPaise, proof.paytmToBankPaise, proof.expectedToBankPaise,
  ]), [["B06", 0, 120000, 120000], ["B07", 95000, 0, 95000], ["B08", 30000, 0, 30000]]);
  const pending = proofFor(result, "B09");
  assert.equal(pending.status, "review");
  assert.equal(pending.reasonCode, "not due");
  assert.ok(pending.nextStep);
});

test("an additional effective fee authorization clears B08 without changing bank or reported net", () => {
  const fixture = loadFixture();
  const original = proofFor(runClose(fixture), "B08");
  fixture.feeAuthorizations.push({ ...demoFeeAuthorization });
  const result = runClose(fixture);
  const authorized = proofFor(result, "B08");
  assert.deepEqual(counts(result), { actionable: 2, clear: 6, review: 2, actionableTotalPaise: 215000 });
  assert.equal(authorized.status, "clear");
  assert.equal(authorized.expectedToBankPaise, 0);
  assert.equal(authorized.bankPaise, original.bankPaise);
  assert.equal(authorized.reportedPaise, original.reportedPaise);
  assert.ok(authorized.evidenceRowIds.includes(demoFeeAuthorization.sourceRowId));
});

test("all proofs cite existing source rows and include calculation steps", () => {
  const fixture = loadFixture();
  const sourceIds = new Set(Object.values(fixture).filter(Array.isArray).flat().map((row) => row.sourceRowId));
  for (const proof of runClose(fixture).proofs) {
    assert.ok(proof.evidenceRowIds.length);
    assert.ok(proof.evidenceRowIds.every((id) => sourceIds.has(id)));
    assert.ok(proof.calculationSteps.length && proof.calculationSteps.every((line) => line.trim()));
  }
});

test("exact repeated source rows and collection ordering do not affect proofs or fingerprints", () => {
  const fixture = loadFixture();
  const first = runClose(fixture);
  const replay = loadFixture();
  replay.payments.push({ ...replay.payments[0] });
  replay.payments.reverse();
  assert.deepEqual(runClose(replay).proofs, first.proofs);
  const proof = proofFor(first, "B01");
  assert.equal(fingerprintProof(proof, replay), fingerprintProof(proof, fixture));
});

test("distinct deductions against the same authorized refund remain visible and actionable", () => {
  const proof = proofFor(runClose(loadFixture()), "B07");
  assert.equal(proof.status, "actionable");
  assert.equal(proof.reasonCode, "repeated refund deduction");
  assert.equal(proof.expectedToBankPaise, 95000);
  for (const id of ["deduction-B07-01", "deduction-B07-02", "refund-auth-B07", "payment-B07-01"]) {
    assert.ok(proof.evidenceRowIds.includes(id));
  }
});

test("multiple bank matches are held even when one candidate is an exact amount match", () => {
  const proof = proofFor(runClose(loadFixture()), "B10");
  assert.equal(proof.status, "review");
  assert.equal(proof.reasonCode, "ambiguous bank match");
  assert.equal(proof.bankPaise, null);
  assert.equal(proof.paytmToBankPaise, null);
  assert.equal(proof.expectedToBankPaise, null);
  assert.ok(proof.evidenceRowIds.includes("credit-B10-01"));
  assert.ok(proof.evidenceRowIds.includes("credit-B10-02"));
});

test("a sale with no captured payment creates a review proof and an import issue", () => {
  const fixture = loadFixture();
  fixture.sales.push({ ...fixture.sales[0], sourceRowId: "orphan-sale", orderId: "orphan-order", paytmTxnId: "orphan-txn" });
  const result = runClose(fixture);
  const orphan = result.proofs.find((proof) => proof.evidenceRowIds.includes("orphan-sale"));
  assert.equal(orphan.status, "review");
  assert.equal(orphan.reasonCode, "unmatched sale");
  assert.ok(orphan.nextStep);
  assert.ok(result.issues.some((issue) => issue.includes("orphan-sale")));
  assert.deepEqual(counts(result), { actionable: 3, clear: 5, review: 3, actionableTotalPaise: 245000 });
});

test("an input amount change invalidates the fingerprint even when the proof object is reused", () => {
  const fixture = loadFixture();
  const proof = proofFor(runClose(fixture), "B06");
  const original = fingerprintProof(proof, fixture);
  assert.equal(fingerprintProof(proofFor(runClose(fixture), "B06"), fixture), original);
  fixture.bankCredits.find((row) => row.sourceRowId === "credit-B06-01").amountPaise++;
  assert.notEqual(fingerprintProof(proof, fixture), original);
  assert.notEqual(fingerprintProof(proofFor(runClose(fixture), "B06"), fixture), original);
});

test("future credits and authorizations cannot change the close", () => {
  const fixture = loadFixture();
  const future = "2026-11-29T20:00:01+05:30";
  fixture.bankCredits.find((row) => row.sourceRowId === "credit-B10-02").creditedAt = future;
  fixture.refundAuthorizations.find((row) => row.refundId === "refund-B07").approvedAt = future;
  fixture.feeAuthorizations.push({ ...demoFeeAuthorization, effectiveAt: future });
  const result = runClose(fixture);
  assert.equal(proofFor(result, "B10").status, "clear");
  assert.equal(proofFor(result, "B07").reasonCode, "unexpected refund deductions");
  assert.equal(proofFor(result, "B08").reasonCode, "excess fee");
});

test("conflicting source rows and offsetting or combined gaps cannot be actionable", () => {
  const fixture = loadFixture();
  fixture.payments.push({ ...fixture.payments[0], capturedPaise: fixture.payments[0].capturedPaise + 1 });
  fixture.bankCredits.find((row) => row.sourceRowId === "credit-B07-01").amountPaise--;
  fixture.bankCredits.find((row) => row.sourceRowId === "credit-B08-01").amountPaise += 30000;
  const result = runClose(fixture);
  assert.equal(proofFor(result, "B01").reasonCode, "conflicting source rows");
  assert.equal(proofFor(result, "B07").reasonCode, "combined discrepancies");
  const offset = proofFor(result, "B08");
  assert.equal(offset.status, "review");
  assert.equal(offset.paytmToBankPaise, -30000);
  assert.equal(offset.expectedToBankPaise, 0);
});
