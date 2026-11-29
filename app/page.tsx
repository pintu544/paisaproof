"use client";

import { useState } from "react";
import { demoFeeAuthorization, loadFixture, sourceCounts } from "@/lib/fixtures";

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const closeDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "long",
  timeStyle: "short",
});

const sourceLabels = {
  sales: "Khata sales",
  payments: "Captured payments",
  refundAuthorizations: "Refund authorizations",
  feeAuthorizations: "Fee authorizations",
  batches: "Settlement batches",
  deductions: "Settlement deductions",
  bankCredits: "Bank credits",
} satisfies Record<keyof ReturnType<typeof sourceCounts>, string>;

export default function ClosePage() {
  const [fixture, setFixture] = useState(loadFixture);
  const counts = sourceCounts(fixture);
  const feeApplied = fixture.feeAuthorizations.some(
    (row) => row.sourceRowId === demoFeeAuthorization.sourceRowId,
  );

  function applyFeeAuthorization() {
    if (feeApplied) return;
    setFixture({
      ...fixture,
      feeAuthorizations: [...fixture.feeAuthorizations, { ...demoFeeAuthorization }],
    });
  }

  return (
    <>
      <header className="masthead">
        <div className="frame wordmark">Paisa<span>Proof</span></div>
      </header>
      <main className="frame workspace">
        <h1>Daily close</h1>
        <p className="shop">Demo Kirana Store, Ghatkopar West, Mumbai</p>
        <p className="close-time">
          Close time <time dateTime={fixture.closeAt}>{closeDate.format(new Date(fixture.closeAt))} IST</time>
        </p>
        <p className="dataset">Synthetic demo data.</p>

        <div className="controls">
          <button className="primary" onClick={() => setFixture(loadFixture())}>Load demo</button>
          <button disabled title="Available after the proof engine lands (slice 2)">Run close</button>
          <button onClick={() => setFixture(loadFixture())}>Reset</button>
          <button disabled={feeApplied} onClick={applyFeeAuthorization}>
            Apply demo fee authorization
          </button>
        </div>

        <div className="records">
          <section className="panel" aria-labelledby="sources-title">
            <h2 id="sources-title">Source counts</h2>
            <dl className="sources" aria-live="polite">
              {Object.entries(sourceLabels).map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{counts[key as keyof typeof counts]}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="panel" aria-labelledby="batches-title">
            <h2 id="batches-title">Settlement batches</h2>
            <div className="table-scroll">
              <table aria-labelledby="batches-title">
                <thead>
                  <tr>
                    <th scope="col">Batch</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="numeric">Payments</th>
                    <th scope="col" className="numeric">Reported net</th>
                  </tr>
                </thead>
                <tbody>
                  {fixture.batches.map((batch) => (
                    <tr key={batch.sourceRowId}>
                      <th scope="row">{batch.batchId}</th>
                      <td className="status">{batch.status}</td>
                      <td className="numeric">{fixture.payments.filter((payment) => payment.batchId === batch.batchId).length}</td>
                      <td className="numeric">{money.format(batch.reportedNetPaise / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
