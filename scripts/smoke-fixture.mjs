import assert from "node:assert/strict";
import { loadFixture, sourceCounts } from "../lib/fixtures.ts";

const fixture = loadFixture();
const { closeAt, sales, payments, batches, deductions, refundAuthorizations, bankCredits } = fixture;
assert.deepEqual(fixture, loadFixture());
assert.deepEqual(sourceCounts(fixture), {
  sales: 120, payments: 120, refundAuthorizations: 2, feeAuthorizations: 2,
  batches: 10, deductions: 5, bankCredits: 10,
});

const sourceRows = [sales, payments, batches, deductions, refundAuthorizations, fixture.feeAuthorizations, bankCredits].flat();
assert.equal(new Set(sourceRows.map((row) => row.sourceRowId)).size, sourceRows.length);
assert.equal(new Set(sales.map((sale) => sale.orderId)).size, 120);
assert.equal(new Set(sales.map((sale) => sale.paytmTxnId)).size, 120);
assert.equal(new Set(payments.map((payment) => payment.paytmTxnId)).size, 120);

for (const batch of batches) {
  const batchPayments = payments.filter((payment) => payment.batchId === batch.batchId);
  assert.equal(batchPayments.length, 12);
  for (const payment of batchPayments) {
    const sale = sales.find((row) => row.paytmTxnId === payment.paytmTxnId);
    assert.equal(sale?.amountPaise, payment.capturedPaise);
    assert(Number.isSafeInteger(payment.capturedPaise));
  }
  const gross = batchPayments.reduce((sum, payment) => sum + payment.capturedPaise, 0);
  const reportedDeductions = deductions.filter((row) => row.batchId === batch.batchId);
  assert.equal(batch.reportedNetPaise, gross - reportedDeductions.reduce((sum, row) => sum + row.amountPaise, 0));

  const credits = bankCredits.filter((row) => row.settlementUtr === batch.settlementUtr);
  if (batch.batchId === "B09") {
    assert.equal(batch.status, "pending");
    assert(Date.parse(batch.dueAt) > Date.parse(closeAt));
    assert.equal(credits.length, 0);
    continue;
  }
  assert.equal(batch.status, "paid");
  assert(Date.parse(batch.dueAt) <= Date.parse(closeAt));
  if (batch.batchId === "B10") {
    assert.equal(credits.length, 2);
    assert.notEqual(credits[0].sourceRowId, credits[1].sourceRowId);
  } else {
    assert.equal(credits.length, 1);
    assert.equal(credits[0].amountPaise, batch.reportedNetPaise - (batch.batchId === "B06" ? 120_000 : 0));
  }
}

const repeatedRefund = deductions.filter((row) => row.batchId === "B07" && row.kind === "refund");
assert.equal(repeatedRefund.length, 2);
const { refundId } = repeatedRefund[0];
assert.ok(refundId);
for (const row of repeatedRefund) {
  assert.equal(row.refundId, refundId);
  assert.equal(row.amountPaise, 95_000);
}
const authorizations = refundAuthorizations.filter((row) => row.refundId === refundId);
assert.equal(authorizations.length, 1);
assert.equal(authorizations[0].amountPaise, 95_000);
assert(payments.some((payment) => payment.batchId === "B07" && payment.paytmTxnId === authorizations[0].paytmTxnId));

console.log("Fixture smoke passed", sourceCounts(fixture));
