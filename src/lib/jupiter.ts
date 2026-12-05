import { isValidBase58SolanaAddress, sanitizeUntrustedMetadata } from "./security";

export interface LiveJupiterQuote {
  endpoint: string;
  inputMint: string;
  outputMint: string;
  trancheInputUi: number;
  trancheCount: number;
  quotedOutUsdc: number;
  priceImpactPct: number;
  slippageBps: number;
  routeLabels: string[];
  durationMs: number;
  rawPreview: unknown;
}

interface JupiterRawResponse {
  inputMint?: string;
  outputMint?: string;
  inAmount?: string;
  outAmount?: string;
  priceImpactPct?: string;
  slippageBps?: number;
  routePlan?: {
    swapInfo?: { label?: string; ammKey?: string };
    percent?: number;
  }[];
}

function toAtomicBigIntString(amountUi: number, decimals: number): string | null {
  if (!Number.isFinite(amountUi) || amountUi <= 0) return null;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) return null;
  const fixed = amountUi.toFixed(decimals);
  const [intPart, fracPart = ""] = fixed.split(".");
  const digits = `${intPart}${fracPart.padEnd(decimals, "0")}`.replace(/^0+/, "") || "0";
  const bi = BigInt(digits);
  return bi > BigInt(0) ? bi.toString() : null;
}

export async function fetchLiveJupiterQuote(params: {
  inputMint: string;
  outputMint: string;
  inputDecimals: number;
  totalAmountUi: number;
  estimatedTotalUsd: number;
}): Promise<LiveJupiterQuote | null> {
  const started = Date.now();
  if (
    !Number.isFinite(params.totalAmountUi) ||
    !Number.isFinite(params.estimatedTotalUsd) ||
    params.totalAmountUi <= 0 ||
    params.estimatedTotalUsd <= 0 ||
    params.inputMint === params.outputMint ||
    !isValidBase58SolanaAddress(params.inputMint) ||
    !isValidBase58SolanaAddress(params.outputMint)
  ) {
    return null;
  }

  // Institutional TWAP sizing: cap single-swap quote tranche at ~$25,000 so AMM routing reflects realistic execution
  let trancheCount = 1;
  let trancheInputUi = params.totalAmountUi;
  if (params.estimatedTotalUsd > 25_000) {
    trancheCount = Math.ceil(params.estimatedTotalUsd / 25_000);
    trancheInputUi = params.totalAmountUi / trancheCount;
  }

  const atomicAmountStr = toAtomicBigIntString(trancheInputUi, params.inputDecimals);
  if (!atomicAmountStr) return null;

  const query = `inputMint=${encodeURIComponent(params.inputMint)}&outputMint=${encodeURIComponent(
    params.outputMint
  )}&amount=${atomicAmountStr}&slippageBps=50`;

  const endpoints = [
    `https://lite-api.jup.ag/swap/v1/quote?${query}`,
    `https://api.jup.ag/swap/v1/quote?${query}`,
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as JupiterRawResponse;
      if (!json.outAmount) continue;

      const quotedOutUsdc = Math.round((Number(json.outAmount) / 1e6) * 100) / 100;
      const priceImpactPct =
        Math.round(Math.abs(Number(json.priceImpactPct || 0)) * 10000) / 100;
      const routeLabels = Array.from(
        new Set(
          (json.routePlan || [])
            .map((r) => sanitizeUntrustedMetadata(r.swapInfo?.label, 32))
            .filter(Boolean)
        )
      );

      return {
        endpoint: url.split("?")[0],
        inputMint: params.inputMint,
        outputMint: params.outputMint,
        trancheInputUi: Math.round(trancheInputUi * 10000) / 10000,
        trancheCount,
        quotedOutUsdc,
        priceImpactPct,
        slippageBps: json.slippageBps ?? 50,
        routeLabels,
        durationMs: Date.now() - started,
        rawPreview: {
          inAmountAtomic: json.inAmount,
          outAmountAtomic: json.outAmount,
          quotedOutUsdc,
          priceImpactPct,
          trancheCount,
          routeLabels,
        },
      };
    } catch {
      continue;
    }
  }

  return null;
}
