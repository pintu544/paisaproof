# PRODUCT.md — PaisaProof

> Written from the approved build brief (`~/workspace/paytm-build/BUILD-PROMPT.md`
> + `~/workspace/paytm-build/BRAND-RESEARCH.md`). No interview was possible in
> this subagent session, so all product truth below is taken verbatim from that
> brief; nothing is inferred beyond it.

## What it is

PaisaProof is a one-day hackathon prototype for the owner of one Mumbai shop
that accepts Paytm UPI and closes its books daily. It produces a local,
merchant-approved support case with reproducible settlement evidence.

The one technical feature: a replayable three-way settlement proof —
independent merchant expectation → Paytm-reported payout → UTR-matched bank
credit — with inputs, formulas, intermediate values, and expandable source
rows. Every amount and status is derived from records by a pure-TypeScript
engine. Money is integer paise; timestamps are ISO strings with offsets.

## Who it serves

One merchant (the shop owner), closing the day's books. The merchant inspects
evidence, approves a draft, and downloads a plaintext support packet. No
login, no upload, no live Paytm/bank integration. All data is bundled
synthetic fixtures, labelled "Synthetic demo data."

## Surfaces (single-page app, Operate mode)

- **Close screen:** shop, fixed close time, Load demo / Run close / Reset /
  Apply demo fee authorization; actionable INR + counts (actionable / clear /
  review), actual elapsed time, batch table with stage outcomes.
- **Batch detail:** expected net → reported net → bank credit with both
  differences, expandable source rows; review reason + next step; approval
  and export for a current actionable draft.
- **Case queue:** Draft / Approved / Exported with current amount and proof
  status, as a panel/tab on the same page.
- **Demo runbook:** Load → Run → open B07, expand both refund deductions →
  open B10, show why held → apply B08 authorization and rerun → approve
  and export B07.

## Seeded outcomes the UI must show honestly

- First run: 3 actionable / 5 clear / 2 review, actionable total 245,000 paise.
- After the B08 demo fee authorization + rerun: 2 actionable / 6 clear /
  2 review, actionable total 215,000 paise.
- B07: two 95,000-paise refund deductions under one refund ID, one matching
  authorization — actionable, discrepancy 95,000 paise.
- B10: two distinct candidate bank rows under one UTR — review, "ambiguous
  bank match", never pick one by amount.
- B06: bank credit 120,000 paise short of reported net — actionable.
- B09: pending, due after close — review, "not due".

## Visual world (Paytm brand — do not invent a palette)

- Navy `#002970` (bands, headers), sky cyan `#00BAF2` (primary actions,
  white text, 8px radius), light cyan `#85EEFC`, cyan wash `#E0F5FD`,
  Indian red `#EB5757` (actionable discrepancies / deductions), page
  `#F7F9FC`, white cards, ink `#000000`/`#101010`, body `#505050`,
  muted `#707070`, borders `#CCCCCC`.
- Status: clear → green `#16A34A`; review → amber `#F59E0B`;
  actionable → red `#EB5757`.
- Inter only (variable font, headlines 600, body 400). Light theme only.
- Wordmark echo: "Paisa" navy + "Proof" cyan.

## Non-goals

No external paid APIs, no live integrations, no PostgreSQL, no background
jobs, no payment actions, no accounts/history. The optional LLM wording
adapter (one server route, Gemini free-tier text model) is last, only after
the no-key workflow passes, and the demo must work with no key.
