import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/wording/route.ts";
import { deterministicWording, REASON_CODES, validateSelection } from "../lib/wording.ts";

test("every reason code has valid deterministic wording", () => {
  assert.ok(REASON_CODES.length > 0);
  for (const reasonCode of REASON_CODES) {
    const wording = deterministicWording(reasonCode);
    assert.equal(wording.source, "deterministic", reasonCode);
    assert.ok(wording.opening && wording.nextStep, reasonCode);
    assert.ok(validateSelection(reasonCode, wording), reasonCode);
    assert.deepEqual(deterministicWording(reasonCode), wording);
  }
});

test("unknown reason codes cannot validate a selection", () => {
  const selection = deterministicWording("balanced");
  assert.equal(validateSelection("unknown", selection), false);
  assert.equal(validateSelection("constructor", selection), false);
});

test("both model selections must exactly match the reason's whitelist", () => {
  const reasonCode = "balanced";
  const selection = deterministicWording(reasonCode);
  assert.equal(validateSelection(reasonCode, { ...selection, opening: "Invented opening." }), false);
  assert.equal(validateSelection(reasonCode, { ...selection, nextStep: selection.nextStep + " " }), false);
  assert.equal(validateSelection(reasonCode, deterministicWording("excess fee")), false);
});

test("forced fallback returns deterministic wording without calling fetch", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected provider call"); });
  const reasonCode = "repeated refund deduction";
  const response = await POST(new Request("http://localhost/api/wording", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reasonCode, forceFallback: true }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), deterministicWording(reasonCode));
  assert.equal(fetch.mock.callCount(), 0);
});
