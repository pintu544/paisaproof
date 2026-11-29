import type { loadFixture } from "./fixtures";
import type { Proof } from "./types";

type Fixture = ReturnType<typeof loadFixture>;
type SourceRow = Fixture[Exclude<keyof Fixture, "closeAt">][number];

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]));
  });
}

function canonicalRows<T>(rows: readonly T[]): T[] {
  const entries = new Map(rows.map((row) => [stableJson(row), row]));
  return [...entries.keys()].sort().map((key) => entries.get(key)!);
}

function indexBy<T>(rows: readonly T[], keyOf: (row: T) => string) {
  const index = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = index.get(key);
    if (group) group.push(row);
    else index.set(key, [row]);
  }
  return index;
}

function timestamp(value: string): number {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    ? Date.parse(value)
    : NaN;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isMoney(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function sum<T>(rows: readonly T[], amountOf: (row: T) => number): number {
  return rows.reduce((total, row) => {
    const amount = amountOf(row);
    return total + (isMoney(amount) ? amount : 0);
  }, 0);
}

function validRow(row: SourceRow): boolean {
  if (!isId(row.sourceRowId)) return false;
  if ("bookedAt" in row) return isId(row.orderId) && isId(row.paytmTxnId) && Number.isFinite(timestamp(row.bookedAt)) && isMoney(row.amountPaise);
  if ("capturedAt" in row) return isId(row.batchId) && isId(row.paytmTxnId) && Number.isFinite(timestamp(row.capturedAt)) && isMoney(row.capturedPaise);
  if ("approvedAt" in row) return isId(row.refundId) && isId(row.paytmTxnId) && Number.isFinite(timestamp(row.approvedAt)) && isMoney(row.amountPaise);
  if ("effectiveAt" in row) return isId(row.batchId) && Number.isFinite(timestamp(row.effectiveAt)) && isMoney(row.amountPaise);
  if ("creditedAt" in row) return isId(row.settlementUtr) && Number.isFinite(timestamp(row.creditedAt)) && isMoney(row.amountPaise);
  if ("reportedNetPaise" in row) {
    return isId(row.batchId) && isId(row.settlementUtr) && Number.isFinite(timestamp(row.dueAt)) &&
      (row.status === "paid" || row.status === "pending") && isMoney(row.reportedNetPaise);
  }
  return isId(row.batchId) && isMoney(row.amountPaise) &&
    ((row.kind === "refund" && isId(row.refundId)) || (row.kind === "fee" && row.refundId === undefined));
}

const reviewSteps = {
  "invalid close timestamp": "Set a valid accounting close timestamp.",
  "unsupported source data": "Check the cited source fields and amounts against the original records.",
  "conflicting source rows": "Resolve the different records sharing a source row ID.",
  "unlinked batch record": "Link the cited records to a settlement batch and rerun close.",
  "ambiguous settlement batch": "Resolve the multiple settlement records for this batch.",
  "ambiguous bank match": "Verify the UTR in the bank statement and settlement records.",
  "ambiguous transaction match": "Verify that each Paytm transaction links to exactly one sale and capture.",
  "unmatched sale": "Find the captured Paytm payment for the khata sale.",
  "unmatched payment": "Find the khata sale for the captured Paytm payment.",
  "sale and capture amount mismatch": "Check the sale and capture amounts for the cited Paytm transaction.",
  "missing capture evidence": "Find the captured payments for this settlement batch.",
  "ambiguous refund authorization": "Resolve the multiple authorizations for the cited refund ID.",
  "refund exceeds capture": "Verify the authorized refunds against the original captured payment.",
  "not due": "Rerun close when the settlement is due.",
  "pending settlement": "Check whether Paytm has marked the settlement paid.",
  "missing bank credit": "Verify the UTR in the bank statement and check for the overdue credit.",
  "inconsistent reported net": "Reconcile Paytm's reported payout with its captures and deductions.",
  "unexpected refund deductions": "Match each refund deduction to its authorization and verify the amount and count.",
  "bank overcredit": "Verify the credited amount in the bank statement.",
  "fee deduction below authorization": "Reconcile the reported fee with the effective fee authorizations.",
  "combined discrepancies": "Reconcile the refund, fee, and bank differences individually.",
} as const;

type ReviewReason = keyof typeof reviewSteps;
type Decision = Pick<Proof, "status" | "reasonCode" | "nextStep">;

function review(reasonCode: ReviewReason): Decision {
  return { status: "review", reasonCode, nextStep: reviewSteps[reasonCode] };
}

function visibleRows(fixture: Fixture): Fixture {
  const close = timestamp(fixture.closeAt);
  // Keep malformed timestamps for validation and exclude only known future rows.
  const visible = (value: string) => !(timestamp(value) > close);
  return {
    closeAt: fixture.closeAt,
    sales: canonicalRows(fixture.sales.filter((row) => visible(row.bookedAt))),
    payments: canonicalRows(fixture.payments.filter((row) => visible(row.capturedAt))),
    refundAuthorizations: canonicalRows(fixture.refundAuthorizations.filter((row) => visible(row.approvedAt))),
    feeAuthorizations: canonicalRows(fixture.feeAuthorizations.filter((row) => visible(row.effectiveAt))),
    batches: canonicalRows(fixture.batches),
    deductions: canonicalRows(fixture.deductions),
    bankCredits: canonicalRows(fixture.bankCredits.filter((row) => visible(row.creditedAt))),
  };
}

export function runClose(fixture: Fixture) {
  const start = performance.now();
  const input = visibleRows(fixture);
  const close = timestamp(input.closeAt);
  const sourceGroups = indexBy(allRows(input), (row) => row.sourceRowId);
  const salesByTxn = indexBy(input.sales, (row) => row.paytmTxnId);
  const paymentsByTxn = indexBy(input.payments, (row) => row.paytmTxnId);
  const refundsByTxn = indexBy(input.refundAuthorizations, (row) => row.paytmTxnId);
  const refundsById = indexBy(input.refundAuthorizations, (row) => row.refundId);
  const batchesById = indexBy(input.batches, (row) => row.batchId);
  const batchesByUtr = indexBy(input.batches, (row) => row.settlementUtr);
  const creditsByUtr = indexBy(input.bankCredits, (row) => row.settlementUtr);

  const paymentsByBatch = indexBy(input.payments, (row) => row.batchId);
  const feesByBatch = indexBy(input.feeAuthorizations, (row) => row.batchId);
  const deductionsByBatch = indexBy(input.deductions, (row) => row.batchId);
  const refundDeductionsById = indexBy(input.deductions.filter((row) => row.kind === "refund"), (row) => row.refundId ?? "");
  const batchIds = new Set([...batchesById.keys(), ...paymentsByBatch.keys(), ...feesByBatch.keys(), ...deductionsByBatch.keys()]);
  const proofs: Proof[] = [];
  const issues: string[] = [];
  if (!Number.isFinite(close)) issues.push("Invalid accounting close timestamp.");

  function evidenceProblem(rows: SourceRow[]): ReviewReason | undefined {
    if (rows.some((row) => (sourceGroups.get(row.sourceRowId)?.length ?? 0) > 1)) return "conflicting source rows";
    if (rows.some((row) => !validRow(row))) return "unsupported source data";
  }

  for (const batchId of [...batchIds].sort()) {
    const settlements = batchesById.get(batchId) ?? [];
    const batch = settlements.length === 1 ? settlements[0] : undefined;
    const payments = paymentsByBatch.get(batchId) ?? [];
    const fees = feesByBatch.get(batchId) ?? [];
    const deductions = deductionsByBatch.get(batchId) ?? [];
    const txnIds = [...new Set(payments.map((row) => row.paytmTxnId))];
    const sales = txnIds.flatMap((id) => salesByTxn.get(id) ?? []);
    const candidatePayments = txnIds.flatMap((id) => paymentsByTxn.get(id) ?? []);
    const refunds = txnIds.flatMap((id) => refundsByTxn.get(id) ?? []);
    const refundDeductions = deductions.filter((row) => row.kind === "refund");
    const reportedRefundsById = indexBy(refundDeductions, (row) => row.refundId ?? "");
    const relatedRefunds = canonicalRows([...new Set([...refunds.map((row) => row.refundId), ...reportedRefundsById.keys()])]
      .flatMap((id) => refundsById.get(id) ?? []));
    const crossBatchRefundDeductions = refunds.flatMap((row) => refundDeductionsById.get(row.refundId) ?? [])
      .filter((row) => row.batchId !== batchId);
    const utrs = [...new Set(settlements.map((row) => row.settlementUtr))];
    const candidateSettlements = utrs.flatMap((utr) => batchesByUtr.get(utr) ?? []);
    const credits = utrs.flatMap((utr) => creditsByUtr.get(utr) ?? []);
    const evidence = [...candidateSettlements, ...sales, ...candidatePayments, ...relatedRefunds,
      ...fees, ...deductions, ...crossBatchRefundDeductions, ...credits];
    const matched = payments.filter((payment) => {
      const candidates = salesByTxn.get(payment.paytmTxnId);
      return candidates?.length === 1 && paymentsByTxn.get(payment.paytmTxnId)?.length === 1 &&
        candidates[0].amountPaise === payment.capturedPaise;
    });
    const matchedTxnIds = new Set(matched.map((row) => row.paytmTxnId));
    const authorizedRefunds = refunds.filter((row) => matchedTxnIds.has(row.paytmTxnId) && refundsById.get(row.refundId)?.length === 1);
    const matchedGross = sum(matched, (row) => row.capturedPaise);
    const captureGross = sum(payments, (row) => row.capturedPaise);
    const authorizedRefund = sum(authorizedRefunds, (row) => row.amountPaise);
    const authorizedFee = sum(fees, (row) => row.amountPaise);
    const reportedRefund = sum(refundDeductions, (row) => row.amountPaise);
    const reportedFee = sum(deductions.filter((row) => row.kind === "fee"), (row) => row.amountPaise);
    const deductionTotal = sum(deductions, (row) => row.amountPaise);
    const expected = matchedGross - authorizedRefund - authorizedFee;
    const reported = batch && isMoney(batch.reportedNetPaise) ? batch.reportedNetPaise : 0;
    const credit = batch && candidateSettlements.length === 1 && credits.length === 1 ? credits[0] : undefined;
    const bank = credit && validRow(credit) && sourceGroups.get(credit.sourceRowId)?.length === 1 ? credit.amountPaise : null;
    const merchantGap = expected - reported;
    const bankGap = bank === null ? null : reported - bank;
    const endToEnd = bank === null ? null : expected - bank;
    const feeGap = reportedFee - authorizedFee;

    const repeatGroups = authorizedRefunds.filter((row) => reportedRefundsById.get(row.refundId)?.length === 2);
    const refundEntriesMatch = [...reportedRefundsById.keys()].every((id) => authorizedRefunds.some((row) => row.refundId === id)) &&
      authorizedRefunds.every((row) => {
        const entries = reportedRefundsById.get(row.refundId) ?? [];
        return (entries.length === 1 || entries.length === 2) && entries.every((entry) => entry.amountPaise === row.amountPaise);
      });

    function decide(): Decision {
      const problem = evidenceProblem(evidence);
      if (!Number.isFinite(close)) return review("invalid close timestamp");
      if (problem) return review(problem);
      if (!settlements.length) return review("unlinked batch record");
      if (!batch) return review("ambiguous settlement batch");
      if (candidateSettlements.length > 1 || credits.length > 1) return review("ambiguous bank match");
      if (!payments.length) return review("missing capture evidence");
      if (txnIds.some((id) => (salesByTxn.get(id)?.length ?? 0) > 1 || (paymentsByTxn.get(id)?.length ?? 0) > 1)) {
        return review("ambiguous transaction match");
      }
      if (payments.some((row) => !salesByTxn.has(row.paytmTxnId))) return review("unmatched payment");
      if (matched.length !== payments.length) return review("sale and capture amount mismatch");
      if (relatedRefunds.some((row) => (refundsById.get(row.refundId)?.length ?? 0) > 1)) return review("ambiguous refund authorization");
      if (matched.some((row) => sum(refundsByTxn.get(row.paytmTxnId) ?? [], (refund) => refund.amountPaise) > row.capturedPaise)) {
        return review("refund exceeds capture");
      }
      if (![matchedGross, captureGross, authorizedRefund, authorizedFee, deductionTotal, expected, merchantGap, endToEnd ?? 0].every(Number.isSafeInteger) || expected < 0) {
        return review("unsupported source data");
      }
      if (timestamp(batch.dueAt) > close) return review("not due");
      if (batch.status === "pending") return review("pending settlement");
      if (captureGross - deductionTotal !== reported) return review("inconsistent reported net");
      if (bankGap === null) return review("missing bank credit");
      if (bankGap < 0) return review("bank overcredit");
      if (!refundEntriesMatch || repeatGroups.length > 1 || crossBatchRefundDeductions.length) {
        return review("unexpected refund deductions");
      }
      if (feeGap < 0) return review("fee deduction below authorization");

      const repeatedRefund = repeatGroups[0];
      if (repeatedRefund) {
        if (bankGap === 0 && feeGap === 0 && merchantGap > 0 && merchantGap === repeatedRefund.amountPaise) {
          return { status: "actionable", reasonCode: "repeated refund deduction" };
        }
        return review("combined discrepancies");
      }
      if (feeGap > 0) {
        if (bankGap === 0 && merchantGap === feeGap) return { status: "actionable", reasonCode: "excess fee" };
        return review("combined discrepancies");
      }
      if (merchantGap !== 0) return review("combined discrepancies");
      if (bankGap > 0) return { status: "actionable", reasonCode: "short bank credit" };
      return { status: "clear", reasonCode: "balanced" };
    }

    const decision = decide();
    if (!settlements.length) issues.push(`No settlement batch for ${batchId}.`);
    proofs.push({
      batchId,
      ...decision,
      expectedPaise: expected,
      reportedPaise: reported,
      bankPaise: bank,
      merchantToPaytmPaise: merchantGap,
      paytmToBankPaise: bankGap,
      expectedToBankPaise: endToEnd,
      evidenceRowIds: evidenceIds(evidence),
      calculationSteps: [
        `Expected net (paise) = matched capture gross ${matchedGross} - authorized refunds ${authorizedRefund} - authorized fees ${authorizedFee} = ${expected}`,
        `Calculated reported net (paise) = capture gross ${captureGross} - reported deductions ${deductionTotal} (refunds ${reportedRefund}, fees ${reportedFee}) = ${captureGross - deductionTotal}`,
        batch
          ? `Merchant to Paytm (paise) = expected ${expected} - reported ${reported} = ${merchantGap}`
          : "Merchant to Paytm cannot be verified without a unique settlement row.",
        ...(bank === null ? [`Bank gaps unavailable (${credits.length} candidate bank rows).`] : [
          `Paytm to bank (paise) = reported ${reported} - bank ${bank} = ${bankGap}`,
          `Expected to bank (paise) = expected ${expected} - bank ${bank} = ${endToEnd}`,
        ]),
      ],
    });
  }

  const orphanGroups: [SourceRow[], ReviewReason][] = [
    [input.sales.filter((row) => !paymentsByTxn.has(row.paytmTxnId)), "unmatched sale"],
    [input.refundAuthorizations.filter((row) => !paymentsByTxn.has(row.paytmTxnId)), "unlinked batch record"],
    [input.bankCredits.filter((row) => !batchesByUtr.has(row.settlementUtr)), "unlinked batch record"],
  ];
  for (const [rows, reason] of orphanGroups) {
    for (const [id, group] of indexBy(rows, (row) => row.sourceRowId)) {
      const decision = review(evidenceProblem(group) ?? reason);
      issues.push(`${id}: ${decision.reasonCode}. ${decision.nextStep}`);
      let batchId = `unlinked:${id}`;
      while (batchIds.has(batchId)) batchId = `unlinked:${batchId}`;
      batchIds.add(batchId);
      proofs.push({
        batchId,
        ...decision,
        expectedPaise: 0,
        reportedPaise: 0,
        bankPaise: null,
        merchantToPaytmPaise: 0,
        paytmToBankPaise: null,
        expectedToBankPaise: null,
        evidenceRowIds: evidenceIds(group),
        calculationSteps: ["Settlement amounts and gaps are unavailable without a linked batch."],
      });
    }
  }

  const summary = { actionable: 0, clear: 0, review: 0, actionableTotalPaise: 0, elapsedMs: 0 };
  for (const proof of proofs) {
    summary[proof.status]++;
    if (proof.status === "actionable") summary.actionableTotalPaise += proof.expectedToBankPaise ?? 0;
  }
  summary.elapsedMs = performance.now() - start;
  return { proofs, summary, issues };
}

function allRows(fixture: Fixture): SourceRow[] {
  return [...fixture.sales, ...fixture.payments, ...fixture.refundAuthorizations, ...fixture.feeAuthorizations,
    ...fixture.batches, ...fixture.deductions, ...fixture.bankCredits];
}

function evidenceIds(rows: SourceRow[]): string[] {
  return [...new Set(rows.map((row) => row.sourceRowId))].sort();
}

export function fingerprintProof(proof: Proof, fixture: Fixture): string {
  const ids = new Set(proof.evidenceRowIds);
  const rows = canonicalRows(allRows(visibleRows(fixture)).filter((row) => ids.has(row.sourceRowId)));
  const input = stableJson({ closeAt: fixture.closeAt, rows, proof });
  // cyrb53, a synchronous non-cryptographic fingerprint.
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    first = Math.imul(first ^ char, 2654435761);
    second = Math.imul(second ^ char, 1597334677);
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second = Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);
  return (4294967296 * (2097151 & second) + (first >>> 0)).toString(16).padStart(14, "0");
}
