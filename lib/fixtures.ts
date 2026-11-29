import type {
  BankCredit,
  FeeAuthorization,
  KhataSale,
  PaytmPayment,
  RefundAuthorization,
  SettlementBatch,
  SettlementDeduction,
} from "./types";

export const closeAt = "2026-11-29T20:00:00+05:30";
const authorizedAt = "2026-11-29T15:00:00+05:30";
const paidDueAt = "2026-11-29T18:00:00+05:30";

export const demoFeeAuthorization: FeeAuthorization = {
  sourceRowId: "fee-auth-B08-demo",
  batchId: "B08",
  effectiveAt: closeAt,
  amountPaise: 30_000,
};

export function loadFixture() {
  let seed = 20261129;
  const sales: KhataSale[] = [];
  const payments: PaytmPayment[] = [];
  const refundAuthorizations: RefundAuthorization[] = [];
  const feeAuthorizations: FeeAuthorization[] = [
    { sourceRowId: "fee-auth-B03", batchId: "B03", effectiveAt: authorizedAt, amountPaise: 5_000 },
    { sourceRowId: "fee-auth-B08", batchId: "B08", effectiveAt: authorizedAt, amountPaise: 10_000 },
  ];
  const batches: SettlementBatch[] = [];
  const deductions: SettlementDeduction[] = [
    { sourceRowId: "deduction-B02-01", batchId: "B02", kind: "refund", refundId: "refund-B02", amountPaise: 25_000 },
    { sourceRowId: "deduction-B03-01", batchId: "B03", kind: "fee", amountPaise: 5_000 },
    { sourceRowId: "deduction-B07-01", batchId: "B07", kind: "refund", refundId: "refund-B07", amountPaise: 95_000 },
    { sourceRowId: "deduction-B07-02", batchId: "B07", kind: "refund", refundId: "refund-B07", amountPaise: 95_000 },
    { sourceRowId: "deduction-B08-01", batchId: "B08", kind: "fee", amountPaise: 40_000 },
  ];
  const bankCredits: BankCredit[] = [];

  for (const [batchId, amountPaise] of [["B02", 25_000], ["B07", 95_000]] as const) {
    refundAuthorizations.push({
      sourceRowId: `refund-auth-${batchId}`,
      refundId: `refund-${batchId}`,
      paytmTxnId: `upi-${batchId}-01`,
      approvedAt: authorizedAt,
      amountPaise,
    });
  }

  for (let batch = 1; batch <= 10; batch++) {
    const batchId = `B${String(batch).padStart(2, "0")}`;
    const settlementUtr = String(629330000000 + batch);
    let grossPaise = 0;

    for (let payment = 1; payment <= 12; payment++) {
      const sequence = String(payment).padStart(2, "0");
      const rowKey = `${batchId}-${sequence}`;
      const paytmTxnId = `upi-${rowKey}`;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const amountPaise = 100_000 + (seed % 100_001);
      sales.push({
        sourceRowId: `sale-${rowKey}`,
        orderId: `order-${rowKey}`,
        paytmTxnId,
        bookedAt: `2026-11-29T12:${sequence}:00+05:30`,
        amountPaise,
      });
      payments.push({
        sourceRowId: `payment-${rowKey}`,
        paytmTxnId,
        batchId,
        capturedAt: `2026-11-29T12:${sequence}:15+05:30`,
        capturedPaise: amountPaise,
      });
      grossPaise += amountPaise;
    }

    const reportedDeductions = deductions
      .filter((row) => row.batchId === batchId)
      .reduce((sum, row) => sum + row.amountPaise, 0);
    const reportedNetPaise = grossPaise - reportedDeductions;
    const pending = batchId === "B09";
    batches.push({
      sourceRowId: `settlement-${batchId}`,
      batchId,
      settlementUtr,
      dueAt: pending ? "2026-11-30T18:00:00+05:30" : paidDueAt,
      status: pending ? "pending" : "paid",
      reportedNetPaise,
    });

    if (pending) continue;

    bankCredits.push({
      sourceRowId: `credit-${batchId}-01`,
      settlementUtr,
      creditedAt: paidDueAt,
      amountPaise: reportedNetPaise - (batchId === "B06" ? 120_000 : 0),
    });
    if (batchId === "B10") {
      bankCredits.push({
        sourceRowId: "credit-B10-02",
        settlementUtr,
        creditedAt: "2026-11-29T18:05:00+05:30",
        amountPaise: reportedNetPaise - 10_000,
      });
    }
  }

  return { closeAt, sales, payments, refundAuthorizations, feeAuthorizations, batches, deductions, bankCredits };
}

export function sourceCounts(fixture = loadFixture()) {
  return {
    sales: fixture.sales.length,
    payments: fixture.payments.length,
    refundAuthorizations: fixture.refundAuthorizations.length,
    feeAuthorizations: fixture.feeAuthorizations.length,
    batches: fixture.batches.length,
    deductions: fixture.deductions.length,
    bankCredits: fixture.bankCredits.length,
  };
}
