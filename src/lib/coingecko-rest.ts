import {
  isValidBase58SolanaAddress,
  SafeUserError,
  sanitizeUntrustedMetadata,
} from "./security";

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 200;
const MAX_STALE_MS = 300_000; // Hard 5-minute ceiling on stale-on-error fallback
const cache = new Map<string, CacheEntry<unknown>>();

function pruneCache(now: number) {
  for (const [k, entry] of cache.entries()) {
    if (now - entry.fetchedAt > MAX_STALE_MS) {
      cache.delete(k);
    }
  }
  while (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    cache.delete(oldestKey);
  }
}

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
  ttlMs = 60_000,
  options?: { skipCacheIfEmptyData?: boolean }
): Promise<{
  data: T;
  durationMs: number;
  endpoint: string;
  stale: boolean;
  fetchedAt: string;
}> {
  const started = Date.now();
  const { tier, baseUrl, headers } = getCgRestConfig();
  const cacheKey = `${tier}:${path}`;
  const now = Date.now();
  const hit = cache.get(cacheKey);

  if (hit && hit.expiresAt > now) {
    // Refresh LRU order on hit
    cache.delete(cacheKey);
    cache.set(cacheKey, hit);
    return {
      data: hit.value as T,
      durationMs: Date.now() - started,
      endpoint: path,
      stale: false,
      fetchedAt: new Date(hit.fetchedAt).toISOString(),
    };
  }

  // Delete entries older than MAX_STALE_MS immediately
  const usableStale = hit && now - hit.fetchedAt <= MAX_STALE_MS ? hit : null;
  if (hit && !usableStale) {
    cache.delete(cacheKey);
  }

  const res = await fetch(`${baseUrl}${path}`, {
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    if (usableStale) {
      return {
        data: usableStale.value as T,
        durationMs: Date.now() - started,
        endpoint: path,
        stale: true,
        fetchedAt: new Date(usableStale.fetchedAt).toISOString(),
      };
    }
    throw new Error(`Upstream CoinGecko HTTP ${res.status}`);
  }

  const data = (await res.json()) as T;
  const rawDataField =
    typeof data === "object" && data !== null && "data" in data
      ? (data as Record<string, unknown>).data
      : undefined;
  const isEmptyArrayData =
    Boolean(options?.skipCacheIfEmptyData) &&
    Array.isArray(rawDataField) &&
    rawDataField.length === 0;

  const fetchedAtMs = Date.now();
  if (!isEmptyArrayData && cacheKey.length <= 256) {
    pruneCache(fetchedAtMs);
    cache.set(cacheKey, {
      value: data,
      fetchedAt: fetchedAtMs,
      expiresAt: fetchedAtMs + ttlMs,
    });
  }

  return {
    data,
    durationMs: Date.now() - started,
    endpoint: path,
    stale: false,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
  };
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

  const baseSymbol =
    sanitizeUntrustedMetadata(
      baseInc?.symbol || (a.name || "TOKEN").split("/")[0].trim(),
      18
    ) || "TOKEN";
  const baseName = sanitizeUntrustedMetadata(baseInc?.name || baseSymbol, 36) || baseSymbol;
  const rawBaseAddr = (baseInc?.address || baseId.replace(/^solana_/, "")).trim();
  const baseAddress = isValidBase58SolanaAddress(rawBaseAddr) ? rawBaseAddr : "";

  const rawPoolAddr = (a.address || raw.id.replace(/^solana_/, "")).trim();
  const poolAddress = isValidBase58SolanaAddress(rawPoolAddr) ? rawPoolAddr : "";

  const dexName =
    sanitizeUntrustedMetadata(
      dexInc?.name || dexId.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      32
    ) || "Solana DEX";

  const poolName = sanitizeUntrustedMetadata(a.name || `${baseSymbol} / SOL`, 42) || `${baseSymbol} / SOL`;

  const ageHours = a.pool_created_at
    ? Math.max(0, Math.round(((Date.now() - new Date(a.pool_created_at).getTime()) / 3_600_000) * 10) / 10)
    : null;

  const buys24h = n(a.transactions?.h24?.buys, 0);
  const sells24h = n(a.transactions?.h24?.sells, 0);
  const totalTx = buys24h + sells24h;
  const buyPressurePct = totalTx > 0 ? Math.round((buys24h / totalTx) * 1000) / 10 : 50;

  return {
    poolAddress,
    poolName,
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

const CANONICAL_SOLANA_MINTS: Record<string, string> = {
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  JUPITER: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  TRUMP: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN",
  RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  PYTH: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
  PENGU: "2zMMhcVQEXDtdEjfvsFS7oL7H3oGuDXb9728759Fpump",
  POPCAT: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
  JTO: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
  ORCA: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
};

export async function resolveSolanaPool(query: string): Promise<{
  pool: ResolvedPool;
  endpoint: string;
  durationMs: number;
  stale: boolean;
  fetchedAt: string;
}> {
  const rawCleaned = query.trim().replace(/^solana_/, "").replace(/^\$+/, "").slice(0, 80);
  if (!rawCleaned) {
    throw new SafeUserError("Provide a valid Solana ticker, mint address, or pool address.", 400);
  }
  // Map canonical tickers (e.g. JUP -> JUPyiwr... instead of JupUSD) and common program-ID mixups
  const upper = rawCleaned.toUpperCase();
  const cleaned =
    CANONICAL_SOLANA_MINTS[upper] ||
    (rawCleaned.startsWith("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZ")
      ? CANONICAL_SOLANA_MINTS.JUP
      : rawCleaned);

  // 1. If it looks like a 32-44 char base58 Solana address, try direct pool lookup first
  if (isValidBase58SolanaAddress(cleaned)) {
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
          stale: direct.stale,
          fetchedAt: direct.fetchedAt,
        };
      }
    } catch {
      // Might be a token mint instead of pool address — try token pools next
    }

    try {
      const tokenPools = await cgRestFetch<{ data: RawPool[]; included?: RawIncluded[] }>(
        `/onchain/networks/solana/tokens/${cleaned}/pools?include=base_token,quote_token,dex&page=1`,
        60_000,
        { skipCacheIfEmptyData: true }
      );
      if (tokenPools.data?.data?.length) {
        return {
          pool: normalizeRawPool(tokenPools.data.data[0], tokenPools.data.included),
          endpoint: tokenPools.endpoint,
          durationMs: tokenPools.durationMs,
          stale: tokenPools.stale,
          fetchedAt: tokenPools.fetchedAt,
        };
      }
    } catch {
      // Fallback to search below
    }
  }

  // 2. Search pools by ticker/name on Solana (skip caching empty search misses)
  const search = await cgRestFetch<{ data: RawPool[]; included?: RawIncluded[] }>(
    `/onchain/search/pools?query=${encodeURIComponent(cleaned)}&network=solana&include=base_token,quote_token,dex&page=1`,
    60_000,
    { skipCacheIfEmptyData: true }
  );

  const best = search.data?.data?.[0];
  if (!best) {
    throw new SafeUserError(
      `No active Solana pool found for "${sanitizeUntrustedMetadata(cleaned, 32)}". Try a ticker (BONK, JUP, WIF) or Solana mint/pool address.`,
      404
    );
  }

  return {
    pool: normalizeRawPool(best, search.data.included),
    endpoint: search.endpoint,
    durationMs: search.durationMs,
    stale: search.stale,
    fetchedAt: search.fetchedAt,
  };
}
