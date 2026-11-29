export const WORDING_OPTIONS = {
  "invalid close timestamp": {
    openings: ["The close time is invalid.", "The close needs a valid date and time."],
    nextSteps: ["Set a valid accounting close time.", "Correct the close time and run close again."],
  },
  "unsupported source data": {
    openings: ["Some source records could not be used.", "The proof contains source data that needs checking."],
    nextSteps: ["Check the cited values against the original records.", "Review the source fields and amounts before running close again."],
  },
  "conflicting source rows": {
    openings: ["Different records share the same source row ID.", "The cited records conflict under one row ID."],
    nextSteps: ["Check which record is correct.", "Resolve the conflicting records before running close again."],
  },
  "unlinked batch record": {
    openings: ["The cited records could not be linked to a settlement batch.", "These records need a settlement batch link."],
    nextSteps: ["Link the records to a batch and run close again.", "Find the settlement batch for the cited records."],
  },
  "ambiguous settlement batch": {
    openings: ["More than one settlement record matches this batch.", "This batch has multiple settlement records."],
    nextSteps: ["Check which settlement record belongs to this batch.", "Resolve the duplicate batch references in the settlement records."],
  },
  "ambiguous bank match": {
    openings: ["The UTR does not identify a unique bank match.", "The settlement reference has more than one possible match."],
    nextSteps: ["Verify the UTR in the bank statement and settlement records.", "Check both sets of records to confirm which settlement and credit belong together."],
  },
  "ambiguous transaction match": {
    openings: ["A Paytm transaction has multiple possible sale or capture records.", "A sale or capture could not be matched uniquely."],
    nextSteps: ["Confirm that each transaction links to one sale and one capture.", "Compare the sale and capture records for the cited transaction."],
  },
  "unmatched sale": {
    openings: ["This khata sale has no matching Paytm capture.", "The proof could not find a capture for this sale."],
    nextSteps: ["Find the captured Paytm payment for the sale.", "Check the Paytm payment records for this khata sale."],
  },
  "unmatched payment": {
    openings: ["A captured Paytm payment has no matching khata sale.", "The proof could not find a sale for a captured payment."],
    nextSteps: ["Find the khata sale for the captured payment.", "Look up the cited Paytm transaction in the khata."],
  },
  "sale and capture amount mismatch": {
    openings: ["The sale and captured payment amounts differ.", "The khata amount differs from the Paytm capture."],
    nextSteps: ["Check both amounts for the cited transaction.", "Compare the original sale and payment records."],
  },
  "missing capture evidence": {
    openings: ["The proof has no captured payments for this batch.", "This batch is missing records of captured payments."],
    nextSteps: ["Find the captured payments for this batch.", "Check the Paytm payment records for this batch."],
  },
  "ambiguous refund authorization": {
    openings: ["Multiple authorizations share the same refund ID.", "The refund could not be linked to a single authorization."],
    nextSteps: ["Confirm which authorization applies to this refund.", "Review the authorizations that share the cited refund ID."],
  },
  "refund exceeds capture": {
    openings: ["The authorized refunds exceed the captured payment.", "More was authorized for refund than the original captured amount."],
    nextSteps: ["Check the authorized refunds against the original payment.", "Compare the refund approvals with the captured amount."],
  },
  "not due": {
    openings: ["This settlement is due after the accounting close.", "The settlement is still within its payout window."],
    nextSteps: ["Run close again when the settlement is due.", "Check this batch again at its scheduled settlement time."],
  },
  "pending settlement": {
    openings: ["Paytm reports that the settlement is pending.", "The settlement is still marked pending."],
    nextSteps: ["Check whether Paytm has marked the settlement paid.", "Look for a status update in the Paytm settlement records."],
  },
  "missing bank credit": {
    openings: ["No matching bank credit was found for the due settlement.", "The bank records have no credit matching this settlement UTR."],
    nextSteps: ["Look up the settlement UTR in the bank statement.", "Check the bank statement for the overdue credit."],
  },
  "inconsistent reported net": {
    openings: ["The reported payout differs from captures minus deductions.", "Paytm's payout total does not match the cited payment and deduction records."],
    nextSteps: ["Compare the reported payout with the captures and deductions.", "Check the payment and deduction records against the reported total."],
  },
  "unexpected refund deductions": {
    openings: ["The refund deductions do not match the authorization records.", "The refund records show a deduction pattern that needs review."],
    nextSteps: ["Match each deduction to its approval and check the amount and count.", "Review the refund IDs, amounts, and number of deductions."],
  },
  "bank overcredit": {
    openings: ["The bank credited more than Paytm reported.", "The bank credit is higher than the reported payout."],
    nextSteps: ["Verify the credited amount in the bank statement.", "Compare the bank credit with the reported payout."],
  },
  "fee deduction below authorization": {
    openings: ["Paytm deducted less in fees than the shop authorized.", "The reported fee is below the authorized amount."],
    nextSteps: ["Compare the fee deduction with the authorizations in effect at close.", "Check the reported fee against the approved fee records."],
  },
  "combined discrepancies": {
    openings: ["The proof does not isolate a single supported cause for the difference.", "The settlement differences need to be checked individually."],
    nextSteps: ["Check the refund, fee, and bank differences individually.", "Compare the source records at each stage of the settlement."],
  },
  "repeated refund deduction": {
    openings: ["Paytm deducted the same authorized refund twice.", "Two deductions cite the same approved refund."],
    nextSteps: ["Ask support to investigate the repeated deduction.", "Share both deduction records and the refund approval with support."],
  },
  "excess fee": {
    openings: ["Paytm deducted more in fees than the shop authorized.", "The reported fee exceeds the approved fee."],
    nextSteps: ["Ask support to review the fee deduction.", "Share the reported and approved fee records with support."],
  },
  "short bank credit": {
    openings: ["The bank credited less than Paytm reported.", "The bank credit is lower than the reported payout."],
    nextSteps: ["Ask support to trace the payout using the settlement UTR.", "Share the reported payout and matching bank credit with support."],
  },
  balanced: {
    openings: ["The expected payout, reported payout, and bank credit agree.", "The settlement amounts match across all three records."],
    nextSteps: ["Continue closing the day's books.", "Keep the matched records for your close."],
  },
} as const;

export type ReasonCode = keyof typeof WORDING_OPTIONS;
export type WordingSelection = { opening: string; nextStep: string };

export const REASON_CODES = Object.keys(WORDING_OPTIONS) as ReasonCode[];

export function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === "string" && Object.hasOwn(WORDING_OPTIONS, value);
}

export function deterministicWording(reasonCode: ReasonCode) {
  const { openings, nextSteps } = WORDING_OPTIONS[reasonCode];
  return { opening: openings[0], nextStep: nextSteps[0], source: "deterministic" as const };
}

export function validateSelection(reasonCode: unknown, selection: unknown): selection is WordingSelection {
  if (!isReasonCode(reasonCode) || !selection || typeof selection !== "object") return false;
  if (!("opening" in selection) || !("nextStep" in selection)) return false;

  const { openings, nextSteps } = WORDING_OPTIONS[reasonCode];
  return openings.some((option) => option === selection.opening)
    && nextSteps.some((option) => option === selection.nextStep);
}
