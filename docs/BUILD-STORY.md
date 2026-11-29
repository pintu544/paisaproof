# PaisaProof — how it was planned and built

Working notes from the build, written the way a developer actually thinks through a
problem — not a brochure. Every claim below is tied to the code in this repo and to
real dates. The live demo is at https://paisaproof-tau.vercel.app; the demo runbook
is in the [README](./../README.md#demo-runbook); the diagrams are
[docs/er-diagram.svg](./er-diagram.svg) and [docs/architecture.svg](./architecture.svg).

## 0. The build in one paragraph

A Mumbai kirana owner takes Paytm UPI all day and closes the books at 8 pm. Three
records have to agree — the shop's own khata ledger, Paytm's settlement report, and
the bank credit against a UTR — and no single screen shows all three. PaisaProof
recomputes what the shop should have received from its own records, checks Paytm's
reported payout and the bank credit against it, and turns each disagreement into a
support case the owner can inspect, approve, and export with the evidence attached.
Built solo in one day (29 Nov 2026) for the Paytm Build for India AI Hackathon,
Mumbai. 18/18 tests, rehearsal 10/10, live click-through 8/8.

## 1. The problem, before any code

Start with the merchant's day, not with a stack. A kirana store in Ghatkopar West
takes QR payments all day — dozens of small UPI sales, each one a row in a khata
ledger. At 8 pm the owner closes: Paytm says a payout was made, the bank shows a
credit, and the two numbers are supposed to match the day's sales minus refunds
minus fees. "The close doesn't add up" means exactly one of three things, and the
owner usually cannot tell which: Paytm reported less than the shop is owed, the
bank credited less than Paytm reported, or the shop's own arithmetic is wrong.

The first questions, asked before any code existed:

- **What are the three records, exactly?** The khata (what the shop sold), the
  settlement report (what Paytm says it paid, and what it deducted), and the bank
  statement (what actually landed, keyed by UTR). If the design cannot name the
  fields of each record, it cannot reconcile them.
- **What does "prove" mean here?** Not a feeling and not a dashboard. A proof is
  a computation the owner can re-derive: here are the input rows, here is the
  formula, here are the intermediate values, here is the gap in paise. If any
  input row changes, the proof must change with it — otherwise it is a screenshot,
  not a proof.
- **What must the agent never do?** Guess. The consequential decision is sending
  a case to Paytm support, and a wrong case costs the merchant credibility. So
  anything ambiguous — two bank credits under one UTR, a batch not yet due, a
  deduction with no matching authorization — goes to a review queue with a next
  step, never to an auto-generated claim. And the export itself is gated on the
  merchant's own approval, bound to the exact proof that was approved.
- **What is the one thing this has to do?** One replayable three-way settlement
  proof. Everything else — the screens, the wording helper, the polish — serves
  that, and anything that does not serve it does not get built today.

## 2. Research first: what wins at a Paytm hackathon

The spec and the research were written on 23 Nov 2026, six days before the build
(`BUILD-PROMPT.md`, `RESEARCH.md` in `~/workspace/paytm-build/`). The research
looked at what actually won earlier Paytm editions, not at generic hackathon advice:

- **Dukaan Dost** — one of three Bengaluru winners, 19 Sept 2026. One tea stall,
  12 regulars who had stopped coming, ~₹10,000 a month at stake. The agent read
  the shop's ledger, priced offers against its history, rejected unprofitable
  ones, and called the owner in Hindi. A randomized holdout measured the impact —
  and the team showed a campaign with a *negative* result. The financial
  calculations lived in code.
- **NETRĀ** — Top 10 finalist. A kirana copilot turning transaction patterns into
  demand signals, tested on 12,015 transactions across 205 merchants. Its
  strongest angle was the privacy boundary around a useful benchmark.
- **KAVACH** — Razorpay Buildathon. Linked orders by shared identifiers so a
  suspicious ring emerged from individually ordinary orders; the demo deliberately
  exposed a false positive and showed the reasoning trail.
- **Intent Mesh** (Hyderabad winner) — a ₹800 budget for an eggless cake made the
  constraint visible. **FinSaathi** (Mumbai + Pune winner) — a 2 a.m. hospital
  bill, a plan in under two minutes.

The pattern that came out of those five: **one user, one moment they recognise,
one action done by hand today, one case the system refuses, one number the judges
can verify.** PaisaProof copies that shape deliberately: one shop, closing time,
the support case assembled by hand today, B10 held instead of guessed, and one
number — ₹2,450 — that a judge can reproduce by clicking Run close.

The event itself: Paytm Build for India AI Hackathon, Mumbai (devSemble). The
selection mail landed 27 Nov 2026, 20:15 IST; the finale is on-site at Paytm,
Waterstones Corporate Campus, Marol, on Sun 29 Nov. The brief's track is
Merchant Growth AI. One discrepancy is still unresolved at the time of writing:
the pitch deck's Slide 1 says "AI-Powered Financial Journeys" — the deck and the
registration must be checked against each other before the pitch.

## 3. Decomposition: from "reconcile settlements" to entities, rules, proof

"Reconcile settlements" is vague. The decomposition turned it into nine entities
([docs/er-diagram.svg](./er-diagram.svg)), a decision procedure, and a proof
object. Each entity exists because a demo beat needs it:

| Entity | Why it exists | Demo beat it serves |
| --- | --- | --- |
| `KhataSale` | The shop's own record of what was sold. Without it there is no independent expectation — only Paytm's word. | Every batch: matched capture gross |
| `PaytmPayment` | What Paytm says it captured, per transaction. Matched to a sale by exact `paytmTxnId` **and** equal amount. | Every batch: the match itself |
| `RefundAuthorization` | The one authorized refund. A deduction is only legitimate if exactly one authorization exists for its `refundId`. | B07: one 95,000-paise approval |
| `FeeAuthorization` | An authorized fee, additive per batch. The live demo change is adding one of these. | B08: 30,000-paise authorization clears the fee case |
| `SettlementBatch` | Paytm's reported payout for a batch, with its UTR, due time, status, and reported net. | Every batch: the reported leg |
| `SettlementDeduction` | Each deduction row Paytm applied. Distinct rows may share one `refundId` — that is the whole point. | B07: two 95,000-paise rows, one `refundId` |
| `BankCredit` | What the bank actually credited, keyed by UTR. Exactly one match is required. | B06: short credit; B10: two credits, one UTR |
| `Proof` | The computed result per batch: expected, reported, bank, the three gaps, status, reason, next step, evidence row IDs, calculation steps. | The close summary: 3 / 5 / 2, ₹2,450 |
| `SupportCase` | A draft → approved → exported case, bound to a proof by `proofFingerprint`. | B07: approve → download `PaisaProof-B07.txt` |

The three-way proof is three **independent** computations, not one number checked
three ways (`lib/engine.ts`, `runClose()`):

1. **Merchant expectation** — matched capture gross − unique authorized refunds
   − authorized fees = `expectedPaise`.
2. **Paytm reported** — capture gross − reported deductions (refunds + fees) =
   `reportedPaise`, which must equal `SettlementBatch.reportedNetPaise`.
3. **Bank credit** — `BankCredit` matched by `settlementUtr`; exactly one row, or
   the batch is held.

The gaps are then `expected − reported` (merchant → Paytm), `reported − bank`
(Paytm → bank), and `expected − bank` (end-to-end), all in integer paise with
**zero-paise tolerance** and no netting of one gap against another.

The decision procedure is deliberately narrow. A paid, due batch with complete
evidence is actionable for exactly three patterns — a short bank credit with a
balanced merchant leg, an excess fee with an exactly matching bank credit, or one
repeated, fully linked refund deduction with an exactly matching bank credit and
no fee difference. Everything else — pending, not due, ambiguous bank match,
conflicting duplicates, unmatched rows, combined discrepancies, overcredits —
goes to review. There are 21 review reasons in `lib/engine.ts`, each with a
concrete next step ("Verify the UTR in the bank statement."). The narrowness is
the point: a wide rule would escalate clean batches, and the demo proves it does
not — 0 of 5 clean batches escalated.

The fixture is deterministic, not random: a seeded generator produces 120 sales
and 120 payments, 12 per batch, with the three seeded discrepancies (B06 short
bank credit ₹1,200; B07 repeated refund ₹950; B08 excess fee ₹300) and two review
cases (B09 not due, B10 ambiguous bank match), plus two negative controls (an
authorized partial refund in B02, a valid authorized fee in B03) so the engine
has to *not* flag clean batches. Expected outcomes live in the tests, which the
engine cannot read — the engine only ever sees rows.

## 4. Decisions and trade-offs — what was deliberately not built

| Decision | Why | What it costs |
| --- | --- | --- |
| Next.js App Router + strict TypeScript + Tailwind, npm | Fastest path to a real, clickable demo in one day; strict types catch money-shape mistakes at compile time. | No server persistence — state lives in the browser session and a refresh resets it. |
| In-memory state, no database | There is nothing to persist between sessions in a one-day demo; a DB would have been a day of setup for zero demo value. | No history across visits; export history exists only for the session. |
| Bundled synthetic fixture only | No Paytm or bank credentials exist for a hackathon demo, and a parser for a production Paytm export is a different product. The fixture is labelled "Synthetic demo data" everywhere. | Every number is synthetic. Ticket sizes (₹1,000–2,000 per sale) are high for kirana UPI — a known, visible simplification. |
| No live Paytm or bank integration | Same reason, plus it would have put real money movement one bug away from the demo. | The "plugs into reality" step — a settlement-report upload, then Paytm for Business integration — is a next step, not a feature. |
| The model only writes words | The spec's hard rule: no model calls for accounting, decisions, citations, approvals, or export. The route sends only a validated reason code and whitelisted wording options; the model picks one opening and one next step. Amounts, evidence, row IDs and decisions never leave the server. | The AI looks thin to a cold judge — it is wording selection, not reasoning. That is the honest trade, and the pitch says so: "AI writes the words, never the money." |
| Server-only key, deterministic fallback | `POST /api/wording` reads `LLM_API_KEY` server-side (OpenAI `gpt-4o-mini`, 8 s timeout, selection validated against the whitelist). No key, an invalid reply, or a provider failure falls back to deterministic wording. | The demo works with no key at all — which is also why the AI is invisible unless the toggle is on. The toggle now defaults on. |
| `cyrb53` proof fingerprint | A fast, synchronous, non-cryptographic fingerprint over the canonical input rows and the proof. It binds an approval to the exact proof: change a row, the fingerprint changes, the approval is invalidated. | It is **replayable, not cryptographic**. No third party can verify it and nothing is signed. The README says "replayable proof" for exactly this reason. |
| One page, three panels | Close screen, batch detail, case queue in one interface — the whole demo is five clicks and the judges never leave the page. | No separate merchant dashboard, no history view, no mobile layout work beyond laptop widths (1280 / 1440 verified). |

What was not built, in one line each: no login (nothing to protect in a local
demo), no upload UI (the fixture is bundled), no background jobs (the close runs
in milliseconds), no Gemini adapter (OpenAI is verified live; a swap is pure
risk), no chat or LLM-generated explanations (unverifiable in a day, and it
would put the model on the money path).

## 5. The build, slice by slice — 29 Nov 2026

Built with Codex CLI, slice by slice, each slice verified, tested, and pushed
before the next started. Two standing instructions from Pintu during the build:
"Take your time, don't be in hurry" and "after each functionality build, verify
and test, then push it" — and after Slice 1, "don't ask me for approval, start on
your own". Times are IST.

| Slice | Commit | Time | What it proved |
| --- | --- | --- | --- |
| 1 — Scaffold | `cdace97` | 10:52 | Next.js 16 App Router, strict TS, Tailwind 4, deterministic 120-sale / 10-batch fixture, close screen. Done when the app loads with no credentials and shows 120 captured payments in 10 batches. |
| 2 — Proof engine | `2d97246` | 10:56 | The three-way proof (`lib/engine.ts`) + 10 regression tests. Proves 3 actionable / 5 clear / 2 review and 245,000 paise — then 2 / 6 / 2 and 215,000 after the B08 authorization. |
| 3 — Cases | `4646537` | 11:02 | Run close, evidence drilldown, case lifecycle (`lib/cases.ts`). Proves: unchanged rerun creates no duplicate drafts, approval is required before download, a changed proof invalidates approval, B07 approves and exports with its source rows. |
| 4 — Wording | `cecfde9` | 11:06 | Optional OpenAI wording adapter (`gpt-4o-mini`) + `scripts/rehearse.mjs` + layout polish. Proves the no-key workflow first, then the adapter: `/api/wording` returns `source: "ai"` live, `"deterministic"` on forced fallback. |
| README | `5d83974` | 11:09 | Demo numbers, proof flow, run instructions, AI disclosure, live demo link, repo metadata (description + 7 topics + homepage, verified). |

The OpenAI key was Pintu's call mid-build ("use openai key, it's best and have
$20 credit") — verified present in Doppler and valid (HTTP 200 on `/v1/models`)
before the adapter was wired to it, and set as an encrypted production variable
on Vercel. The demo works fully with no key; the key only enables the AI
wording.

## 6. Verification before polish — and what each check caught

Polish came last on purpose. The order was: engine tests, rehearsal, live
click-through, *then* the visual pass — because a polished screen that proves
the wrong numbers is worse than an ugly screen that proves the right ones.

- **18/18 tests** (`npm test`, re-run while writing this: 18 pass, 0 fail).
  Engine 10 (`tests/engine.test.mjs`), cases 4 (`tests/cases.test.mjs`),
  wording 4 (`tests/wording.test.mjs`). They cover the seeded outcomes, source-row
  replay, exact duplicates, refund duplication, ambiguous UTR, and the authorized
  fee change. What they caught during the build: the slices were not marked done
  until these passed — Slice 2's whole definition of done was the 3/5/2 and 2/6/2
  numbers.
- **Rehearsal 10/10** (`npm run rehearse`, `scripts/rehearse.mjs`). Load → Run
  close (3/5/2, ₹2,450) → B07 shows both 95,000-paise deductions under one
  refund ID → B10 held for ambiguous bank match → B08 fee authorization → rerun
  (2/6/2, ₹2,150) → approve B07 → export packet contains batch, UTR, reason,
  formula, row IDs and source values → unchanged rerun creates no duplicate
  drafts, approval preserved.
- **Live click-through 8/8** (29 Nov, 11:10–11:12 IST, 1919×998 laptop width).
  Every step driven in the real browser against the live Vercel deployment,
  including downloading `PaisaProof-B07.txt` and reading its contents back to
  verify batch, UTR, reason, formula, row IDs and source values. What it caught:
  the close time rendered as "8:00 pmIST" (missing space), and Load demo produced
  no visible change because the fixture already auto-loads — both fixed in the
  polish pass (NBSP in the date, a Sonner toast on Load demo).
- **Win research + Kiro CLI, 29 Nov ~11:20 IST** (`win-research-2026-11-29.md`).
  Kiro CLI 3.7.1 scored the build **4/10** as a cold judge would see it
  (calibrated ~5.5–6 once the live key and the deck are counted). What it caught:
  `reset()` never cleared `exportHistory`, so Exported survived Reset; the AI
  wording toggle defaulted off, so a judge saw no AI at all; and "verifiable
  proof" oversold the `cyrb53` fingerprint. All three were fixed the same
  morning in the polish pass (commit `eadf874`, 11:27 IST): AI wording defaults
  on, `reset()` clears export history, README says "replayable proof", plus a
  ₹2,450 headline and B07 auto-open after Run close. The polish pass's own
  Impeccable detector returned one finding — `[overused-font] Inter` — kept
  deliberately: Inter is Paytm's own typeface, so the brand token wins.
- **What was deliberately not "fixed" after verification:** the ₹1,000–2,000
  ticket sizes (changing them changes every number in the demo), the demo fee
  button's `effectiveAt = closeAt` (it reads as scripted; it is the spec's demo
  control, and the rehearsal depends on it), and the synthetic fixture itself.

## 7. What the numbers mean — and what they don't

3 actionable / 5 clear / 2 review, ₹2,450; after the B08 authorization, 2 / 6 / 2,
₹2,150. Those numbers are exact, reproducible, and verified three ways (tests,
rehearsal, live click-through). They are also **synthetic**: 120 invented sales
for an invented shop, with three invented discrepancies. Nothing here is a
real-merchant result, and the pitch must not present it as one. The claim is
narrower and stronger than a real-world accuracy number would be: *on labelled
data, the engine finds every seeded discrepancy, escalates zero clean batches,
and holds every ambiguous case* — 3/3, 0/5, 2/2.

## 8. Honest limits

- There is **no separate GRILL / SPEC / DESIGN pack** for this build. The
  one-day format ran on `BUILD-PROMPT.md` as the spec — it carries the data
  model, engine rules, screens, and build order — and the build followed it
  slice by slice. Do not present this repo as having a spec pack it does not have.
- The proof is **replayable and deterministic, not cryptographic**. The
  fingerprint is `cyrb53` (`lib/engine.ts:312`, commented as non-cryptographic).
  Nothing is signed; no third party can verify a packet independently.
- The track name is **unverified**: the brief says Merchant Growth AI, the pitch
  deck says AI-Powered Financial Journeys. It changes the pitch (a growth line
  is mandatory for one, optional for the other) and it must be checked against
  the registration.
- The **submission / shortlisting channel is unknown** at the time of writing —
  no published route for how the prototype, video, or deck reach the judges.
  That is the biggest structural risk, not anything in the code.
- The demo video was still being recorded when this file was written. The
  offline fallback is the video plus the screenshots in `docs/screenshots/` and
  this README on the laptop.
