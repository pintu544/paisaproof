import { deterministicWording, isReasonCode, validateSelection, WORDING_OPTIONS } from "../../../lib/wording.ts";

const systemPrompt = "Pick exactly one opening and one next-step wording from the supplied options for the reason code. Copy both exactly. Return a JSON object with the keys opening and nextStep and no other text.";

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("reasonCode" in body) || !isReasonCode(body.reasonCode)) {
    return new Response("Invalid reason code.", { status: 400 });
  }
  if ("forceFallback" in body && typeof body.forceFallback !== "boolean") {
    return new Response("Invalid forceFallback value.", { status: 400 });
  }

  const { reasonCode } = body;
  const deterministic = deterministicWording(reasonCode);
  if ("forceFallback" in body && body.forceFallback === true) return Response.json(deterministic);

  const key = process.env.LLM_API_KEY?.trim();
  if (!key) return Response.json(deterministic);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify({ reasonCode, ...WORDING_OPTIONS[reasonCode] }) },
        ],
      }),
    });
    if (response.status === 200) {
      const result = await response.json();
      const content: unknown = result?.choices?.[0]?.message?.content;
      const selection: unknown = typeof content === "string" ? JSON.parse(content) : null;
      if (validateSelection(reasonCode, selection)) {
        return Response.json({ opening: selection.opening, nextStep: selection.nextStep, source: "ai" });
      }
    }
  } catch {
    // Keep the demo working when the provider or its response is unavailable.
  } finally {
    clearTimeout(timeout);
  }
  return Response.json({ ...deterministic, source: "fallback" });
}
