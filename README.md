# PaisaProof

Three-way settlement proof for a Paytm merchant: merchant expectation → Paytm-reported payout → UTR-matched bank credit.

**Live demo:** https://paisaproof-tau.vercel.app

## What it proves

A Mumbai shop owner expects a certain amount from a day's sales. Paytm reports a payout. The bank shows a credit against a UTR. PaisaProof checks all three against each other and produces a verifiable proof for every settlement batch: expected amount, reported payout, bank credit, and — where they disagree — the exact gap with the source rows that explain it.

Demo numbers (verified by the test suite): a close of 120 sales across 10 batches finds **3 actionable gaps / 5 clear / 2 held for review**, with **₹2,450 actionable**. After the B08 demo fee authorization is applied and the close is rerun, it becomes **2 actionable / 6 clear / 2 review** and **₹2,150** — the authorized fee clears, nothing else moves. The two held batches are never auto-resolved: one is not yet due, the other has an ambiguous bank match where the UTR does not identify a unique credit.

## How the proof works

- **Expectation** — every khata sale is matched to a captured Paytm payment; the expected settlement for a batch is the sum of its matched sales.
- **Reported payout** — Paytm's settlement record for the batch, minus its cited deductions (refunds, fees). Each deduction must cite a source row; an unauthorized deduction is an actionable gap.
- **Bank credit** — the batch's UTR is matched against bank credits. Exactly one match is required; zero or multiple matches hold the batch for review instead of guessing.
- **Proof fingerprint** — each batch proof is hashed over its stable source values, so any change to a source row invalidates the proof (and any approval made against it).
- **Case lifecycle** — actionable batches become draft cases; a case can only be approved after its proof is current, and only an approved case can be exported as a packet with its source rows. Rerunning an unchanged close reuses the same drafts — no duplicates.
- **Wording helper (optional)** — case wording is deterministic by default. With the AI wording toggle on, a server route asks OpenAI (gpt-4o-mini) to pick wording from a fixed whitelist for the case's reason code; the model never sees amounts, evidence, row IDs, or decisions, and any failure falls back to the deterministic wording. The demo works fully with no key configured.

## Stack

Next.js App Router, strict TypeScript, Tailwind CSS. In-memory state, pure-TypeScript money and reconciliation, bundled synthetic fixtures only. No login, no upload, no live Paytm or bank integration, no database, no background jobs.

All demo data is **synthetic demo data** — Demo Kirana Store, Ghatkopar West, Mumbai.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # 18 tests: proof engine, case lifecycle, wording
npm run smoke      # fixture counts
npm run rehearse   # headless end-to-end demo rehearsal (10 steps)
```

Demo flow: Load demo → Run close → open B07 and expand both refund deductions → open B10 to see why it is held → apply the B08 demo fee authorization and rerun → approve B07 → download its export packet.

## AI disclosure

Built with Codex CLI. The optional wording helper uses OpenAI (gpt-4o-mini) for wording selection only, via a server-side route; no key is required to use the app.
