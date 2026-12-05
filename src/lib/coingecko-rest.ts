interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

export function getCgRestConfig() {
  const tier = process.env.COINGECKO_API_TIER === "pro" ? "pro" : "demo";
  const key = process.env.COINGECKO_API_KEY?.trim() || "";
  const baseUrl =
    tier === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (key) {
    headers[tier === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = key;
  }
  return { tier, baseUrl, headers };
}

export async function cgRestFetch<T>(
  path: string,
  ttlMs = 60_000
): Promise<{ data: T; durationMs: number; endpoint: string }> {
  const started = Date.now();
  const { tier, baseUrl, headers } = getCgRestConfig();
  const cacheKey = `${tier}:${path}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { data: hit.value as T, durationMs: Date.now() - started, endpoint: path };
  }

  const res = await fetch(`${baseUrl}${path}`, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    if (hit) {
      return { data: hit.value as T, durationMs: Date.now() - started, endpoint: path };
    }
    const text = await res.text();
    throw new Error(`CoinGecko ${res.status} on ${path}: ${text.slice(0, 160)}`);
  }

  const data = (await res.json()) as T;
  cache.set(cacheKey, { value: data, expiresAt: Date.now() + ttlMs });
  return { data, durationMs: Date.now() - started, endpoint: path };
}

export interface RawIncluded {
  id: string;
  type: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
    image_url?: string | null;
  };
}

export interface RawPool {
  id: string;
  attributes: {
    address?: string;
    name?: string;
    base_token_price_usd?: string;
    reserve_in_usd?: string;
    fdv_usd?: string | null;
    market_cap_usd?: string | null;
    pool_created_at?: string | null;
    volume_usd?: { h1?: string; h6?: string; h24?: string };
    price_change_percentage?: { h1?: string; h6?: string; h24?: string };
    transactions?: {
      h1?: { buys?: number; sells?: number; unique_traders?: number };
      h24?: { buys?: number; sells?: number; buyers?: number; sellers?: number; unique_traders?: number };
    };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

export interface ResolvedPool {
  poolAddress: string;
  poolName: string;
  baseSymbol: string;
  baseName: string;
  baseAddress: string;
  dexName: string;
  priceUsd: number;
  reserveUsd: number;
  fdvUsd: number | null;
  ageHours: number | null;
  volume1hUsd: number;
  volume24hUsd: number;
  change1h: number;
  change6h: number;
  change24h: number;
  buys1h: number;
  sells1h: number;
  buys24h: number;
  sells24h: number;
  uniqueTraders24h: number;
  buyPressurePct: number;
  rawPool: RawPool;
}

function n(v: unknown, fb = 0): number {
  const x = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(x) ? x : fb;
}

export function normalizeRawPool(raw: RawPool, included: RawIncluded[] = []): ResolvedPool {
  const incMap = new Map<string, RawIncluded>();
  for (const i of included) incMap.set(i.id, i);

  const a = raw.attributes || {};
  const baseId = raw.relationships?.base_token?.data?.id || "";
  const dexId = raw.relationships?.dex?.data?.id || "solana-dex";
  const baseInc = incMap.get(baseId)?.attributes;
  const dexInc = incMap.get(dexId)?.attributes;

  const baseSymbol = baseInc?.symbol || (a.name || "TOKEN").split("/")[0].trim();
  const baseName = baseInc?.name || baseSymbol;
  const baseAddress = baseInc?.address || baseId.replace(/^solana_/, "");
  const dexName =
    dexInc?.name || dexId.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  const ageHours = a.pool_created_at
    ? Math.max(0, Math.round(((Date.now() - new Date(a.pool_created_at).getTime()) / 3_600_000) * 10) / 10)
    : null;

  const buys24h = n(a.transactions?.h24?.buys, 0);
  const sells24h = n(a.transactions?.h24?.sells, 0);
  const totalTx = buys24h + sells24h;
  const buyPressurePct = totalTx > 0 ? Math.round((buys24h / totalTx) * 1000) / 10 : 50;

  return {
    poolAddress: a.address || raw.id.replace(/^solana_/, ""),
    poolName: a.name || `${baseSymbol} / SOL`,
    baseSymbol,
    baseName,
    baseAddress,
    dexName,
    priceUsd: n(a.base_token_price_usd, 0),
    reserveUsd: n(a.reserve_in_usd, 0),
    fdvUsd: a.fdv_usd ? n(a.fdv_usd, 0) : null,
    ageHours,
    volume1hUsd: n(a.volume_usd?.h1, 0),
    volume24hUsd: n(a.volume_usd?.h24, 0),
    change1h: n(a.price_change_percentage?.h1, 0),
    change6h: n(a.price_change_percentage?.h6, 0),
    change24h: n(a.price_change_percentage?.h24, 0),
    buys1h: n(a.transactions?.h1?.buys, 0),
    sells1h: n(a.transactions?.h1?.sells, 0),
    buys24h,
    sells24h,
    uniqueTraders24h: n(
      a.transactions?.h24?.unique_traders,
      Math.max(n(a.transactions?.h24?.buyers, 0), n(a.transactions?.h24?.sellers, 0))
    ),
    buyPressurePct,
    rawPool: raw,
  };
}

export async function resolveSolanaPool(query: string): Promise<{
  pool: ResolvedPool;
  endpoint: string;
  durationMs: number;
}> {
  const cleaned = query.trim().replace(/^solana_/, "");

  // 1. If it looks like a 32-44 char base58 Solana address, try direct pool lookup first
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleaned)) {
    try {
      const direct = await cgRestFetch<{ data: RawPool; included?: RawIncluded[] }>(
        `/onchain/networks/solana/pools/${cleaned}?include=base_token,quote_token,dex`,
        60_000
      );
      if (direct.data?.data) {
        return {
          pool: normalizeRawPool(direct.data.data, direct.data.included),
          endpoint: direct.endpoint,
          durationMs: direct.durationMs,
        };
      }
    } catch {
      // Might be a token mint instead of pool address — try token pools next
    }

    try {
      const tokenPools = await cgRestFetch<{ data: RawPool[]; included?: RawIncluded[] }>(
        `/onchain/networks/solana/tokens/${cleaned}/pools?include=base_token,quote_token,dex&page=1`,
        60_000
      );
      if (tokenPools.data?.data?.length) {
        return {
          pool: normalizeRawPool(tokenPools.data.data[0], tokenPools.data.included),
          endpoint: tokenPools.endpoint,
          durationMs: tokenPools.durationMs,
        };
      }
    } catch {
      // Fallback to search below
    }
  }

  // 2. Search pools by ticker/name on Solana
  const search = await cgRestFetch<{ data: RawPool[]; included?: RawIncluded[] }>(
    `/onchain/search/pools?query=${encodeURIComponent(cleaned)}&network=solana&include=base_token,quote_token,dex&page=1`,
    60_000
  );

  const best = search.data?.data?.[0];
  if (!best) {
    throw new Error(`No active Solana pool found for "${query}". Try a ticker (BONK, JUP, WIF) or Solana mint/pool address.`);
  }

  return {
    pool: normalizeRawPool(best, search.data.included),
    endpoint: search.endpoint,
    durationMs: search.durationMs,
  };
}
