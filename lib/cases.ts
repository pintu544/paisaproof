import { fingerprintProof } from "./engine.ts";
import type { loadFixture } from "./fixtures";
import type { Proof, SupportCase } from "./types";

type Fixture = ReturnType<typeof loadFixture>;
type SourceType = Exclude<keyof Fixture, "closeAt">;

const sourceLabels: Record<SourceType, string> = {
  sales: "Khata sales",
  payments: "Captured payments",
  refundAuthorizations: "Refund authorizations",
  feeAuthorizations: "Fee authorizations",
  batches: "Settlement batches",
  deductions: "Settlement deductions",
  bankCredits: "Bank credits",
};

export function evidenceGroups(proof: Proof, fixture: Fixture) {
  const ids = new Set(proof.evidenceRowIds);
  return (Object.keys(sourceLabels) as SourceType[]).flatMap((type) => {
    const unique = new Set<string>();
    const rows = fixture[type].filter((row) => {
      if (!ids.has(row.sourceRowId)) return false;
      const at = "bookedAt" in row ? row.bookedAt : "capturedAt" in row ? row.capturedAt
        : "approvedAt" in row ? row.approvedAt : "effectiveAt" in row ? row.effectiveAt
        : "creditedAt" in row ? row.creditedAt : undefined;
      if (at && Date.parse(at) > Date.parse(fixture.closeAt)) return false;
      const key = JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)));
      if (unique.has(key)) return false;
      unique.add(key);
      return true;
    });
    return rows.length ? [{ label: sourceLabels[type], rows }] : [];
  });
}

export function draftRequest(supportCase: SupportCase) {
  const reason = supportCase.reasonCode;
  const description = reason === "short bank credit" ? "The bank credited less than Paytm reported."
    : reason === "repeated refund deduction" ? "Paytm deducted the same authorized refund twice."
    : reason === "excess fee" ? "Paytm deducted more in fees than the shop authorized."
    : `The settlement proof shows ${reason}.`;
  return `Please investigate settlement batch ${supportCase.batchId}. ${description} The expected net exceeds the bank credit by ${supportCase.discrepancyPaise} paise. Please confirm the cause and advise how to resolve the shortfall.`;
}

export function createOrReuseDrafts(proofs: readonly Proof[], existingCases: readonly SupportCase[], fixture: Fixture): SupportCase[] {
  return proofs.filter((proof) => proof.status === "actionable").map((proof): SupportCase => {
    const proofFingerprint = fingerprintProof(proof, fixture);
    const match = existingCases.find((item) => item.batchId === proof.batchId && item.proofFingerprint === proofFingerprint);
    return match ?? {
      id: `case-${proof.batchId}-${proofFingerprint}`,
      batchId: proof.batchId,
      proofFingerprint,
      status: "draft",
      reasonCode: proof.reasonCode,
      evidenceRowIds: [...proof.evidenceRowIds],
      discrepancyPaise: proof.expectedToBankPaise ?? 0,
      updatedAt: fixture.closeAt,
    };
  }).sort((a, b) => b.discrepancyPaise - a.discrepancyPaise);
}

export function approveCase(cases: readonly SupportCase[], caseId: string): SupportCase[] {
  return cases.map((item) => item.id === caseId && item.status === "draft"
    ? { ...item, status: "approved" }
    : item);
}

export function canExport(supportCase: SupportCase, proof: Proof, fixture: Fixture):
  { ok: true } | { ok: false; reason: string } {
  if (supportCase.batchId !== proof.batchId || proof.status !== "actionable" ||
      supportCase.proofFingerprint !== fingerprintProof(proof, fixture)) {
    return { ok: false, reason: "The settlement proof has changed. Review the current proof." };
  }
  if (supportCase.status !== "approved") {
    return { ok: false, reason: supportCase.status === "exported"
      ? "This case has already been exported."
      : "Approve this case before downloading its packet." };
  }
  return { ok: true };
}

export function buildExportPacket(supportCase: SupportCase, proof: Proof, fixture: Fixture): string {
  const utr = fixture.batches.find((row) => row.batchId === proof.batchId)?.settlementUtr;
  const evidence = evidenceGroups(proof, fixture).flatMap(({ label, rows }) => [
    label,
    ...rows.map((row) => JSON.stringify(row)),
  ]);
  return [
    "PaisaProof support request",
    "Synthetic demo data.",
    `Close time: ${fixture.closeAt}`,
    "",
    draftRequest(supportCase),
    "",
    `Batch: ${proof.batchId}`,
    `Settlement UTR: ${utr ?? "Unavailable"}`,
    `Reason: ${proof.reasonCode}`,
    "",
    "Calculation",
    ...proof.calculationSteps,
    "",
    `Evidence row IDs: ${proof.evidenceRowIds.join(", ")}`,
    "",
    "Cited synthetic source values (amounts in paise)",
    ...evidence,
    "",
  ].join("\n");
}

export function applyRun(proofs: readonly Proof[], existingCases: readonly SupportCase[], fixture: Fixture) {
  return {
    cases: createOrReuseDrafts(proofs, existingCases, fixture),
    exportHistory: existingCases.filter((item) => item.status === "exported"),
  };
}
