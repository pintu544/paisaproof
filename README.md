# PaisaProof

Three-way settlement proof for a Paytm merchant: merchant expectation → Paytm-reported payout → UTR-matched bank credit.

**Live demo:** https://paisaproof-tau.vercel.app

## What it proves

A Mumbai shop owner expects a certain amount from a day's sales. Paytm reports a payout. The bank shows a credit against a UTR. PaisaProof checks all three against each other and produces a replayable proof for every settlement batch: expected amount, reported payout, bank credit, and — where they disagree — the exact gap with the source rows that explain it.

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

## Demo runbook

Run this on the live demo: https://paisaproof-tau.vercel.app

### 1. Load demo

Click **Load demo**. The close screen shows the shop (Demo Kirana Store, Ghatkopar West, Mumbai), the fixed close time, and **120 captured payments in 10 batches**. Nothing is proven yet — Run close does that.

![Close screen after Load demo](docs/screenshots/01-close-screen.png)

### 2. Run close

Click **Run close**. The summary shows **3 actionable / 5 clear / 2 review** and an **actionable total of ₹2,450.00**. The batch table lists all 10 batches with their proof status and both leg differences (expected → reported, reported → bank).

![After Run close: 3 actionable, 5 clear, 2 review, ₹2,450](docs/screenshots/02-run-close.png)

### 3. Open B07 — the repeated refund deduction

Click **B07** in the batch table. The detail shows expected net → Paytm reported net → bank credit with both differences, and reason **repeated refund deduction**. Expand **Settlement deductions** and open both rows: each deducts **95,000 paise** under the same refund ID. Expand **Refund authorizations**: there is exactly **one** 95,000-paise approval for that ID, so the second deduction is the gap. The bank credit matches Paytm's reported net, so the net discrepancy is 95,000 paise.

![B07 detail with both 95,000-paise refund deductions expanded](docs/screenshots/03-b07-detail.png)

### 4. Open B10 — the ambiguous bank match

Click **B10**. The batch is held for **review** with reason **ambiguous bank match**. Expand **Bank credits**: two distinct bank rows share the same settlement UTR, so the proof never picks one by amount — the batch stays in review with the next step "Verify the UTR in the bank statement."

![B10 review case with both candidate bank rows](docs/screenshots/04-b10-review.png)

### 5. Apply the B08 demo fee authorization and rerun

Click **Apply demo fee authorization**. The close reruns automatically: the summary becomes **2 actionable / 6 clear / 2 review** and **₹2,150.00**. Open **B08** — it now shows status **clear**: the 30,000-paise fee that was above the authorized fee is now authorized, so the deduction is legitimate and nothing else moves.

![After the B08 authorization: 2 actionable, 6 clear, 2 review, ₹2,150, B08 clear](docs/screenshots/05-b08-cleared.png)

### 6. Approve and export B07

Go back to **B07** and, in the Support request panel, click **Approve**, then **Download packet**. The packet (`PaisaProof-B07.txt`) contains the request, batch, UTR, reason, formula, row IDs and cited synthetic source values. The case moves to the **Exported** queue — approval is required before download works, and a changed proof invalidates the approval. Rerunning Run close unchanged creates **no duplicate drafts**.

![Case queue with the B07 draft approved and exported](docs/screenshots/06-case-queue-exported.png)

## How we built it

The planning journey, written as a developer's working notes rather than a
timeline: the merchant's day and the first questions asked before any code, how
"reconcile settlements" became entities, rules, and the three-way proof, the
decisions and trade-offs (including what was deliberately not built), the
slice-by-slice build, and why verification came before polish.

- [The build story](docs/BUILD-STORY.md) — problem framing, decomposition, decisions, verification, honest limits
- [Entity-relationship diagram](docs/er-diagram.svg) — the nine entities, their joins, and the three proof legs
- [System architecture](docs/architecture.svg) — Next.js on Vercel, the pure-TypeScript engine, and the boundary the model never crosses

## AI disclosure

Built with Codex CLI. The optional wording helper uses OpenAI (gpt-4o-mini) for wording selection only, via a server-side route; no key is required to use the app.
