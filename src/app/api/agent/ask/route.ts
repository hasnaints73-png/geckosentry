import { NextRequest, NextResponse } from "next/server";
import {
  runDueDiligenceAgent,
  runTreasuryPolicyAgent,
  runWhyMovedAgent,
} from "@/lib/agents";

export const dynamic = "force-dynamic";

interface RouteDecision {
  agent: "dd" | "move" | "treasury";
  target: string;
  minStablecoinPct?: number;
  maxSingleAssetPct?: number;
  rationale: string;
}

const DEFAULT_VAULT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const JUP_VAULT = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";

function heuristicRoute(prompt: string): RouteDecision {
  const lower = prompt.toLowerCase();
  const base58Match = prompt.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
  const pctMatches = Array.from(prompt.matchAll(/(\d{1,2})\s*%/g)).map((m) => Number(m[1]));

  // Treasury intent
  if (
    /treasury|vault|squads|wallet|rebalance|runway|stablecoin|policy|holdings|portfolio/i.test(
      lower
    )
  ) {
    let wallet = base58Match?.[0] || DEFAULT_VAULT;
    if (!base58Match && /jupiter|jup/i.test(lower)) {
      wallet = JUP_VAULT;
    }
    return {
      agent: "treasury",
      target: wallet,
      minStablecoinPct: pctMatches[0] ?? 30,
      maxSingleAssetPct: pctMatches[1] ?? 40,
      rationale: `Routed to TREASURY-03 Squads Policy Agent for Solana vault ${wallet.slice(0, 6)}…`,
    };
  }

  // Why did it move intent
  if (/why|move|pump|dump|spike|crash|rally|catalyst|whale|mover|trending/i.test(lower)) {
    const tickerMatch = prompt.match(/\b(BONK|WIF|JUP|SOL|RAY|PYTH|TRUMP|POPCAT|PENGU|FARTCOIN|MEW)\b/i);
    const target = base58Match?.[0] || tickerMatch?.[1]?.toUpperCase() || "";
    return {
      agent: "move",
      target,
      rationale: target
        ? `Routed to MOVE-02 Forensic Agent to explain live price action on ${target}`
        : `Routed to MOVE-02 Forensic Agent to auto-detect and explain today's top Solana mover`,
    };
  }

  // Default: Due-Diligence intent
  const tickerMatch = prompt.match(
    /\b(BONK|WIF|JUP|RAY|PYTH|TRUMP|POPCAT|PENGU|FARTCOIN|MEW|JTO|ORCA|HNT|RENDER|BOME)\b/i
  );
  const stopWords = new Set([
    "check",
    "audit",
    "analyze",
    "is",
    "safe",
    "token",
    "coin",
    "solana",
    "due",
    "diligence",
    "dd",
    "on",
    "for",
    "the",
    "a",
    "an",
    "me",
    "please",
    "run",
    "full",
    "verify",
    "mint",
    "rug",
    "liquidity",
  ]);
  const fallbackWord =
    prompt
      .split(/\s+/)
      .map((w) => w.replace(/[^a-zA-Z0-9]/g, ""))
      .find((w) => w.length >= 2 && !stopWords.has(w.toLowerCase())) || "BONK";

  const target = base58Match?.[0] || tickerMatch?.[1]?.toUpperCase() || fallbackWord;
  return {
    agent: "dd",
    target,
    rationale: `Routed to DD-01 Due-Diligence Agent to verify CoinGecko liquidity, wash risk & Solana RPC authorities on ${target}`,
  };
}

async function classifyIntent(prompt: string): Promise<RouteDecision> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return heuristicRoute(prompt);

  try {
    const sys = `Classify this user request into ONE of 3 Solana agents and return STRICT JSON only:
{"agent":"dd"|"move"|"treasury","target":"ticker or base58 address or empty string","minStablecoinPct":30,"maxSingleAssetPct":40,"rationale":"1 short sentence"}
- "dd": token safety, due diligence, rug check, mint authority, liquidity audit
- "move": why did it move, pump, dump, catalyst, whale trades, top mover
- "treasury": wallet, DAO vault, Squads multisig, rebalance, stablecoin runway, policy check (if no address given, use "${DEFAULT_VAULT}" or "${JUP_VAULT}" for Jupiter)

User request: ${prompt}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: sys }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            maxOutputTokens: 160,
          },
        }),
        signal: AbortSignal.timeout(6000),
      }
    );

    if (!res.ok) return heuristicRoute(prompt);
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return heuristicRoute(prompt);
    const parsed = JSON.parse(raw) as RouteDecision;
    if (!["dd", "move", "treasury"].includes(parsed.agent)) return heuristicRoute(prompt);
    return parsed;
  } catch {
    return heuristicRoute(prompt);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { prompt?: string };
    const prompt = body?.prompt?.trim();
    if (!prompt) {
      return NextResponse.json({ error: "Enter a natural-language instruction for GeckoSentry." }, { status: 400 });
    }

    const decision = await classifyIntent(prompt);

    if (decision.agent === "treasury") {
      const report = await runTreasuryPolicyAgent(decision.target || DEFAULT_VAULT, {
        minStablecoinPct: decision.minStablecoinPct ?? 30,
        maxSingleAssetPct: decision.maxSingleAssetPct ?? 40,
        minPoolLiquidityUsd: 25_000,
      });
      return NextResponse.json({
        routedAgent: "treasury",
        rationale: decision.rationale,
        report,
      });
    }

    if (decision.agent === "move") {
      const report = await runWhyMovedAgent(decision.target || undefined);
      return NextResponse.json({
        routedAgent: "move",
        rationale: decision.rationale,
        report,
      });
    }

    const report = await runDueDiligenceAgent(decision.target || "BONK");
    return NextResponse.json({
      routedAgent: "dd",
      rationale: decision.rationale,
      report,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Autonomous agent execution failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
