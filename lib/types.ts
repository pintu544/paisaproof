export interface KhataSale {
  sourceRowId: string;
  orderId: string;
  paytmTxnId: string;
  bookedAt: string;
  amountPaise: number;
}

export interface PaytmPayment {
  sourceRowId: string;
  paytmTxnId: string;
  batchId: string;
  capturedAt: string;
  capturedPaise: number;
}

export interface RefundAuthorization {
  sourceRowId: string;
  refundId: string;
  paytmTxnId: string;
  approvedAt: string;
  amountPaise: number;
}

export interface FeeAuthorization {
  sourceRowId: string;
  batchId: string;
  effectiveAt: string;
  amountPaise: number;
}

export interface SettlementBatch {
  sourceRowId: string;
  batchId: string;
  settlementUtr: string;
  dueAt: string;
  status: "paid" | "pending";
  reportedNetPaise: number;
}

export interface SettlementDeduction {
  sourceRowId: string;
  batchId: string;
  kind: "refund" | "fee";
  refundId?: string;
  amountPaise: number;
}

export interface BankCredit {
  sourceRowId: string;
  settlementUtr: string;
  creditedAt: string;
  amountPaise: number;
}

export interface Proof {
  batchId: string;
  expectedPaise: number;
  reportedPaise: number;
  bankPaise: number | null;
  merchantToPaytmPaise: number;
  paytmToBankPaise: number | null;
  expectedToBankPaise: number | null;
  status: "clear" | "review" | "actionable";
  reasonCode: string;
  nextStep?: string;
  evidenceRowIds: string[];
  calculationSteps: string[];
}

export interface SupportCase {
  id: string;
  batchId: string;
  proofFingerprint: string;
  status: "draft" | "approved" | "exported";
  reasonCode: string;
  evidenceRowIds: string[];
  discrepancyPaise: number;
  updatedAt: string;
}
