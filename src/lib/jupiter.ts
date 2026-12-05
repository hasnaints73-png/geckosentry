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

export async function fetchLiveJupiterQuote(params: {
  inputMint: string;
  outputMint: string;
  inputDecimals: number;
  totalAmountUi: number;
  estimatedTotalUsd: number;
}): Promise<LiveJupiterQuote | null> {
  const started = Date.now();
  if (params.totalAmountUi <= 0 || params.inputMint === params.outputMint) return null;

  // Institutional TWAP sizing: cap single-swap quote tranche at ~$25,000 so AMM routing reflects realistic execution
  let trancheCount = 1;
  let trancheInputUi = params.totalAmountUi;
  if (params.estimatedTotalUsd > 25_000) {
    trancheCount = Math.ceil(params.estimatedTotalUsd / 25_000);
    trancheInputUi = params.totalAmountUi / trancheCount;
  }

  const atomicAmount = Math.max(
    1,
    Math.floor(trancheInputUi * Math.pow(10, Math.min(9, params.inputDecimals)))
  );

  const query = `inputMint=${encodeURIComponent(params.inputMint)}&outputMint=${encodeURIComponent(
    params.outputMint
  )}&amount=${atomicAmount}&slippageBps=50`;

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

      // USDC output has 6 decimals
      const quotedOutUsdc = Math.round((Number(json.outAmount) / 1e6) * 100) / 100;
      const priceImpactPct =
        Math.round(Math.abs(Number(json.priceImpactPct || 0)) * 10000) / 100;
      const routeLabels = Array.from(
        new Set(
          (json.routePlan || [])
            .map((r) => r.swapInfo?.label)
            .filter((x): x is string => Boolean(x))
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
