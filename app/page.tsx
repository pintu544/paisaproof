"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { applyRun, approveCase, buildExportPacket, canExport, draftRequest, evidenceGroups } from "@/lib/cases";
import { fingerprintProof, runClose } from "@/lib/engine";
import { demoFeeAuthorization, loadFixture } from "@/lib/fixtures";
import type { Proof, SupportCase } from "@/lib/types";
import { deterministicWording, isReasonCode, validateSelection } from "@/lib/wording";
import type { ReasonCode, WordingSelection } from "@/lib/wording";

type Fixture = ReturnType<typeof loadFixture>;
type CloseRun = ReturnType<typeof runClose>;

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const closeDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "long",
  timeStyle: "short",
});
const tabs = ["draft", "approved", "exported"] as const;

function inr(paise: number | null) {
  return paise === null ? "Unavailable" : money.format(paise / 100);
}

function stage(gap: number | null) {
  if (gap === null) return "Unavailable";
  return gap === 0 ? "Matched" : inr(gap);
}

function WordingText({ opening, nextStep, ai = false }: WordingSelection & { ai?: boolean }) {
  return (
    <div className="case-wording" aria-live="polite">
      <p>{opening} {nextStep}</p>
      <small>{ai ? "AI wording" : "Deterministic wording"}</small>
    </div>
  );
}

function AiWording({ reasonCode }: { reasonCode: ReasonCode }) {
  const [aiWording, setAiWording] = useState<WordingSelection | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadWording() {
      try {
        const response = await fetch("/api/wording", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reasonCode }),
          signal: controller.signal,
        });
        if (!response.ok) return;
        const wording = await response.json();
        if (!controller.signal.aborted && wording?.source === "ai" && validateSelection(reasonCode, wording)) {
          setAiWording({ opening: wording.opening, nextStep: wording.nextStep });
        }
      } catch {
        // The deterministic text is already visible.
      }
    }
    void loadWording();
    return () => controller.abort();
  }, [reasonCode]);

  return <WordingText {...(aiWording ?? deterministicWording(reasonCode))} ai={aiWording !== null} />;
}

function BatchDetail({ proof, fixture, supportCase, issue, useAiWording, onApprove, onDownload }: {
  proof: Proof;
  fixture: Fixture;
  supportCase?: SupportCase;
  issue?: string;
  useAiWording: boolean;
  onApprove: (item: SupportCase) => void;
  onDownload: (item: SupportCase, proof: Proof) => void;
}) {
  const batch = fixture.batches.find((row) => row.batchId === proof.batchId);
  const exportCheck = supportCase && canExport(supportCase, proof, fixture);
  const rejection = issue ?? (exportCheck?.ok === false ? exportCheck.reason : undefined);

  return (
    <section id="batch-detail" tabIndex={-1} className="panel" aria-labelledby="detail-title">
      <div className="panel-heading">
        <h2 id="detail-title">Batch {proof.batchId}</h2>
        <span className={`status ${proof.status}`}>{proof.status}</span>
      </div>
      {batch && <p>Settlement UTR <strong>{batch.settlementUtr}</strong></p>}
      <div className="proof-flow">
        <dl className="proof-stages">
          <div><dt>Expected net</dt><dd>{inr(proof.expectedPaise)}</dd></div>
          <div><dt>Paytm reported net</dt><dd>{inr(proof.reportedPaise)}</dd></div>
          <div><dt>Bank credit</dt><dd>{inr(proof.bankPaise)}</dd></div>
        </dl>
        <dl className="proof-differences">
          <div><dt>Expected minus reported</dt><dd>{inr(proof.merchantToPaytmPaise)}</dd></div>
          <div><dt>Reported minus bank</dt><dd>{inr(proof.paytmToBankPaise)}</dd></div>
        </dl>
      </div>
      <p className="reason"><strong>{proof.reasonCode}</strong>
        {!isReasonCode(proof.reasonCode) && proof.nextStep && <> · {proof.nextStep}</>}
      </p>
      {isReasonCode(proof.reasonCode) && (useAiWording
        ? <AiWording key={proof.reasonCode} reasonCode={proof.reasonCode} />
        : <WordingText {...deterministicWording(proof.reasonCode)} />)}

      <details className="evidence-group">
        <summary>Calculation in paise</summary>
        <ul className="source-values">{proof.calculationSteps.map((line) => <li key={line}>{line}</li>)}</ul>
      </details>
      <h3>Source records</h3>
      {evidenceGroups(proof, fixture).map(({ label, rows }) => {
        const duplicateRefund = proof.reasonCode === "repeated refund deduction" && label === "Settlement deductions";
        const ambiguousCredits = proof.reasonCode === "ambiguous bank match" && label === "Bank credits";

        return (
          <details className="evidence-group" key={label}>
            <summary>{label} ({rows.length})</summary>
            <div className={duplicateRefund ? "refund-pair" : ambiguousCredits ? "credit-pair" : undefined}>
              {rows.map(({ sourceRowId, ...values }, index) => (
                <details className="source-row" key={`${sourceRowId}-${index}`}>
                  <summary>
                    {sourceRowId}
                    {duplicateRefund && "refundId" in values && (
                      <span className="refund-summary">
                        <span>refundId <strong>{values.refundId}</strong></span>
                        <span>amountPaise <strong>{values.amountPaise}</strong></span>
                      </span>
                    )}
                    {ambiguousCredits && "amountPaise" in values && "creditedAt" in values && (
                      <span className="credit-summary">
                        <span>creditedAt <time dateTime={values.creditedAt}>{values.creditedAt}</time></span>
                        <span>amountPaise <strong>{values.amountPaise}</strong></span>
                      </span>
                    )}
                  </summary>
                  <dl className="source-values">
                    {Object.entries(values).filter(([field]) => {
                      if (duplicateRefund && (field === "refundId" || field === "amountPaise")) return false;
                      return !ambiguousCredits || (field !== "creditedAt" && field !== "amountPaise");
                    }).map(([field, value]) => (
                      <div key={field}>
                        <dt>{field}</dt><dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ))}
            </div>
          </details>
        );
      })}

      {supportCase && (
        <div className="case-request">
          <h3>Support request <span className="status">· {supportCase.status}</span></h3>
          <p>{draftRequest(supportCase)}</p>
          <div className="controls">
            <button disabled={supportCase.status !== "draft" || Boolean(issue)} onClick={() => onApprove(supportCase)}>Approve</button>
            <button className="primary" disabled={!exportCheck?.ok || Boolean(issue)} onClick={() => onDownload(supportCase, proof)}>
              Download packet
            </button>
          </div>
          {rejection && <p role="status">{rejection}</p>}
        </div>
      )}
    </section>
  );
}

export default function ClosePage() {
  const [fixture, setFixture] = useState(loadFixture);
  const [lastRun, setLastRun] = useState<CloseRun | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [cases, setCases] = useState<SupportCase[]>([]);
  const [exportHistory, setExportHistory] = useState<SupportCase[]>([]);
  const [queueTab, setQueueTab] = useState<(typeof tabs)[number]>("draft");
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [useAiWording, setUseAiWording] = useState(true);
  const [forceFallback, setForceFallback] = useState(false);

  const feeApplied = fixture.feeAuthorizations.some((row) => row.sourceRowId === demoFeeAuthorization.sourceRowId);
  const selectedProof = lastRun?.proofs.find((proof) => proof.batchId === selectedBatchId);
  const selectedCase = cases.find((item) => item.batchId === selectedBatchId);
  const issue = lastRun?.issues.length ? "Resolve the import issues and rerun close before approving or downloading a case." : undefined;
  const attention = lastRun?.proofs.filter((proof) => proof.status === "actionable" || proof.status === "review");
  const queue = queueTab === "exported" ? exportHistory : cases.filter((item) => item.status === queueTab);

  function inspectBatch(batchId: string) {
    setSelectedBatchId(batchId);
    requestAnimationFrame(() => document.getElementById("batch-detail")?.focus());
  }

  function reset() {
    setFixture(loadFixture());
    setLastRun(null);
    setSelectedBatchId(null);
    setCases([]);
    setExportHistory([]);
    setQueueTab("draft");
    setDownloadError(null);
    setUseAiWording(true);
    setForceFallback(false);
  }

  function run(input: Fixture) {
    const start = performance.now();
    const result = runClose(input);
    const elapsedMs = performance.now() - start;
    setLastRun({ ...result, summary: { ...result.summary, elapsedMs } });
    setCases(applyRun(result.proofs, cases, input).cases);
    setDownloadError(null);
    // Auto-open the runbook's hero case: B07 is the top actionable batch
    // in the demo narrative (repeated refund deduction). Fall back to the
    // highest-discrepancy actionable batch if B07 is not actionable.
    const hero = result.proofs.find((proof) => proof.batchId === "B07" && proof.status === "actionable")
      ?? [...result.proofs].filter((proof) => proof.status === "actionable")
        .sort((a, b) => (b.expectedToBankPaise ?? 0) - (a.expectedToBankPaise ?? 0))[0];
    if (hero) inspectBatch(hero.batchId);
  }

  function applyFeeAuthorization() {
    if (feeApplied) return;
    const input = { ...fixture, feeAuthorizations: [...fixture.feeAuthorizations, { ...demoFeeAuthorization }] };
    setFixture(input);
    if (lastRun) run(input);
  }

  function download(item: SupportCase, proof: Proof) {
    const check = canExport(item, proof, fixture);
    if (issue || !check.ok) return;

    let url: string | undefined;
    const link = document.createElement("a");
    try {
      const packet = buildExportPacket(item, proof, fixture);
      url = URL.createObjectURL(new Blob([packet], { type: "text/plain;charset=utf-8" }));
      link.href = url;
      link.download = `PaisaProof-${item.batchId}.txt`;
      document.body.append(link);
      link.click();
    } catch {
      const message = "Could not start the packet download. Try again.";
      setDownloadError(message);
      toast.error(message, { id: "download-packet" });
      return;
    } finally {
      link.remove();
      if (url) {
        const downloadUrl = url;
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      }
    }

    const exported: SupportCase = { ...item, status: "exported" };
    setCases((current) => current.map((entry) => entry.id === item.id ? exported : entry));
    setExportHistory((history) => [...history, exported]);
    setQueueTab("exported");
    setDownloadError(null);
    toast.success(`Packet download started for ${item.batchId}`, { id: "download-packet" });
  }

  return (
    <>
      <header className="masthead">
        <div className="frame wordmark">Paisa<span>Proof</span></div>
      </header>
      <main className="frame workspace">
        <div className="close-heading">
          <h1>Daily close</h1>
          <p className="shop">Demo Kirana Store, Ghatkopar West, Mumbai</p>
          <p className="close-time">
            Close time <time dateTime={fixture.closeAt}>{closeDate.format(new Date(fixture.closeAt))}{"\u00a0"}IST</time>
          </p>
          <p className="dataset">Synthetic demo data.</p>
        </div>

        <div className="controls">
          <button onClick={() => {
            reset();
            toast.success("Demo data loaded — 120 payments in 10 batches", { id: "load-demo" });
          }}>Load demo</button>
          <button className="primary" onClick={() => run(fixture)}>Run close</button>
          <button onClick={reset}>Reset</button>
          <button disabled={feeApplied} onClick={applyFeeAuthorization}>Apply demo fee authorization</button>
        </div>
        <div className="wording-controls">
          <label><input type="checkbox" checked={useAiWording} onChange={(event) => setUseAiWording(event.target.checked)} /> Use AI wording (OpenAI)</label>
          <label><input type="checkbox" checked={forceFallback} onChange={(event) => setForceFallback(event.target.checked)} /> Force fallback</label>
        </div>
        {feeApplied && <p className="fee-note" role="status">B08 demo fee authorization applied.</p>}

        <section className="panel" aria-labelledby="batches-title">
          <h2 id="batches-title">Settlement batches</h2>
          <div aria-live="polite">
            {lastRun ? (
              <>
                {lastRun.summary.actionableTotalPaise > 0 && (
                  <p className="discrepancy-headline" role="status">
                    {inr(lastRun.summary.actionableTotalPaise)} of your settlements don&apos;t add up
                  </p>
                )}
                <dl className="run-summary">
                  <div><dt>Actionable total</dt><dd>{inr(lastRun.summary.actionableTotalPaise)}</dd></div>
                  <div><dt>Actionable</dt><dd>{lastRun.summary.actionable}</dd></div>
                  <div><dt>Clear</dt><dd>{lastRun.summary.clear}</dd></div>
                  <div><dt>Review</dt><dd>{lastRun.summary.review}</dd></div>
                </dl>
                <dl className="run-elapsed">
                  <dt>Elapsed</dt><dd>{lastRun.summary.elapsedMs.toFixed(2)} ms</dd>
                </dl>
              </>
            ) : <p>{fixture.payments.length} captured payments in {fixture.batches.length} batches. Run close to see settlement proofs.</p>}
          </div>
          {lastRun && (
            <>
              {lastRun.issues.length > 0 && (
                <ul className="import-issues">{lastRun.issues.map((message) => <li key={message}>{message}</li>)}</ul>
              )}
              {attention && attention.length > 0 && (
                <section className="attention" aria-labelledby="attention-title">
                  <h3 id="attention-title">Needs attention</h3>
                  <ul className="attention-list">
                    {attention.map((proof) => (
                      <li key={proof.batchId}>
                        <button className="attention-card" data-status={proof.status}
                          aria-pressed={selectedBatchId === proof.batchId} onClick={() => inspectBatch(proof.batchId)}>
                          <span className="attention-top">
                            <strong>{proof.batchId}</strong>
                            <span className={`status ${proof.status}`}>{proof.status}</span>
                          </span>
                          <span className="attention-amount">{inr(proof.expectedToBankPaise)}</span>
                          <span className="attention-reason">{proof.reasonCode}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <div className="table-scroll">
                <table className="batch-table" role="table" aria-labelledby="batches-title">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader" scope="col">Batch</th>
                      <th role="columnheader" scope="col">Proof</th>
                      <th role="columnheader" scope="col">Expected → reported</th>
                      <th role="columnheader" scope="col">Reported → bank</th>
                      <th role="columnheader" scope="col">Reason</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {lastRun.proofs.map((proof) => (
                      <tr role="row" className="batch-row" key={proof.batchId} data-selected={selectedBatchId === proof.batchId} data-status={proof.status}>
                        <th role="rowheader" scope="row">
                          <button className="batch-button" aria-label={`Inspect batch ${proof.batchId}`}
                            aria-pressed={selectedBatchId === proof.batchId} onClick={() => inspectBatch(proof.batchId)}>
                            {proof.batchId}
                          </button>
                        </th>
                        <td role="cell">
                          <span className="mobile-column" aria-hidden="true">Proof</span>
                          <span><span className={`status ${proof.status}`}>{proof.status}</span></span>
                        </td>
                        <td role="cell">
                          <span className="mobile-column" aria-hidden="true">Expected → reported</span>
                          <span>{stage(proof.merchantToPaytmPaise)}</span>
                        </td>
                        <td role="cell">
                          <span className="mobile-column" aria-hidden="true">Reported → bank</span>
                          <span>{stage(proof.paytmToBankPaise)}</span>
                        </td>
                        <td role="cell">
                          <span className="mobile-column" aria-hidden="true">Reason</span>
                          <span>{proof.reasonCode}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {selectedProof && (
          <BatchDetail key={selectedProof.batchId} proof={selectedProof} fixture={fixture} supportCase={selectedCase}
            issue={issue} useAiWording={useAiWording && !forceFallback} onApprove={(item) => {
              if (issue) return;
              setCases((current) => approveCase(current, item.id));
              setQueueTab("approved");
              toast.success(`Case approved for ${item.batchId}`, { id: `approve-${item.batchId}` });
            }} onDownload={download} />
        )}
        {downloadError && <p role="alert">{downloadError}</p>}

        <section className="panel" aria-labelledby="queue-title">
          <h2 id="queue-title">Case queue</h2>
          <div className="queue-tabs" role="group" aria-label="Filter cases by status">
            {tabs.map((tab) => {
              const count = tab === "exported" ? exportHistory.length : cases.filter((item) => item.status === tab).length;
              return (
                <button key={tab} className="status" aria-pressed={queueTab === tab} onClick={() => setQueueTab(tab)}>
                  {tab} <span className={tab === "draft" && count > 0 ? "draft-count" : undefined}>({count})</span>
                </button>
              );
            })}
          </div>
          {queue.length === 0 ? <p className="queue-empty" role="status">No {queueTab} cases.</p> : (
            <div className="table-scroll">
              <table className="queue-table" aria-label={`${queueTab} cases`}>
                <thead><tr><th scope="col">Batch</th><th scope="col">Case status</th><th className="amount" scope="col">Current amount</th><th scope="col">Current proof</th>
                  {queueTab === "exported" && <th className="amount" scope="col">Exported amount</th>}
                </tr></thead>
                <tbody>
                  {queue.map((item, index) => {
                    const proof = lastRun?.proofs.find((entry) => entry.batchId === item.batchId);
                    const changed = proof && item.proofFingerprint !== fingerprintProof(proof, fixture);
                    return (
                      <tr key={`${item.id}-${index}`}>
                        <th scope="row">{proof
                          ? <button className="queue-batch" aria-label={`Inspect batch ${item.batchId}`} onClick={() => inspectBatch(item.batchId)}>{item.batchId}</button>
                          : item.batchId}</th>
                        <td className="status">{item.status}</td>
                        <td className="amount">{inr(proof?.expectedToBankPaise ?? null)}</td>
                        <td>{proof ? <><span className={`status ${proof.status}`}>{proof.status}</span>{changed && " · Proof changed"}</> : "No current proof"}</td>
                        {queueTab === "exported" && <td className="amount">{inr(item.discrepancyPaise)}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel runbook" aria-labelledby="runbook-title">
          <h2 id="runbook-title">Demo runbook</h2>
          <ul>
            <li>Load demo → Run close. Expect 3 actionable, 5 clear, 2 review and 245,000 paise actionable.</li>
            <li>Open B07 → Settlement deductions → expand both rows. Each deducts 95,000 paise for the same refund ID. The refund authorizations show one approval.</li>
            <li>Open B10 → Bank credits. Two credits share the settlement UTR, so the batch is held for review.</li>
            <li>Apply demo fee authorization. The close reruns and B08 clears. Expect 2 actionable, 6 clear, 2 review and 215,000 paise actionable.</li>
            <li>Return to B07 → Approve → Download packet. Find B07 in the Exported queue.</li>
          </ul>
        </section>
      </main>
    </>
  );
}
