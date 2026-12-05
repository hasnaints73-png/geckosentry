import { EvidenceItem } from "./types";

export async function synthesizeGroundedSummary(params: {
  agentRole: string;
  deterministicFallback: string;
  evidence: EvidenceItem[];
}): Promise<{ text: string; engine: "Gemini Grounded" | "Deterministic Grounded" }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { text: params.deterministicFallback, engine: "Deterministic Grounded" };
  }

  try {
    const compactEvidence = params.evidence.map((e) => ({
      id: e.id,
      transport: e.transport,
      label: e.label,
      summary: e.summary,
    }));

    const prompt = `You are ${params.agentRole} inside GeckoSentry (Solana + CoinGecko AI Agent).
Write a crisp 2-3 sentence executive summary strictly grounded in the verified evidence below.
RULES:
1. NEVER invent or extrapolate any number not present in the evidence.
2. Cite the evidence ID inline like [#E1] or [#E2] next to key figures.
3. Keep it direct, institutional, and actionable (max 70 words).

Verified Evidence:
${JSON.stringify(compactEvidence, null, 2)}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 180 },
        }),
        signal: AbortSignal.timeout(7000),
      }
    );

    if (!res.ok) {
      return { text: params.deterministicFallback, engine: "Deterministic Grounded" };
    }
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      return { text: params.deterministicFallback, engine: "Deterministic Grounded" };
    }
    return { text, engine: "Gemini Grounded" };
  } catch {
    return { text: params.deterministicFallback, engine: "Deterministic Grounded" };
  }
}
