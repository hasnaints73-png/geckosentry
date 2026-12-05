import {
  AgentTraceStep,
  CitedClaim,
  DiscoveryPreset,
  DueDiligenceReport,
  EvidenceItem,
  PolicyCheckResult,
  RebalanceOrder,
  TreasuryHolding,
  TreasuryPolicyInput,
  TreasuryPolicyReport,
  WhaleTradeProof,
  WhyMovedReport,
} from "./types";
import { callCoinGeckoMcpExecute } from "./mcp-client";
import {
  cgRestFetch,
  normalizeRawPool,
  RawIncluded,
  RawPool,
  resolveSolanaPool,
} from "./coingecko-rest";
import {
  inspectSolanaMintRpc,
  KNOWN_MINTS,
  readSolanaWalletOnchain,
  SOL_MINT,
  USDC_MINT,
} from "./solana-rpc";
import { synthesizeGroundedSummary } from "./llm";
import { fetchLiveJupiterQuote } from "./jupiter";
import { clampFiniteNumber, isValidBase58SolanaAddress, SafeUserError } from "./security";
import { formatAge, formatPct, formatUsd } from "./format";

interface RawOhlcv {
  data?: { attributes?: { ohlcv_list?: [number, number, number, number, number, number][] } };
}

interface RawTrades {
  data?: {
    attributes?: {
      block_timestamp?: string;
      tx_hash?: string;
      tx_from_address?: string;
      kind?: string;
      volume_in_usd?: string;
      is_anomalous?: boolean;
    };
  }[];
}

export async function getLiveDiscoveryPresets(): Promise<DiscoveryPreset[]> {
  try {
    const res = await cgRestFetch<{ data?: RawPool[]; included?: RawIncluded[] }>(
      "/onchain/networks/solana/trending_pools?page=1&include=base_token,quote_token,dex",
      90_000
    );
    return (res.data?.data || []).slice(0, 8).map((raw) => {
      const p = normalizeRawPool(raw, res.data.included);
      return {
        poolAddress: p.poolAddress,
        name: p.poolName,
        baseSymbol: p.baseSymbol,
        baseAddress: p.baseAddress,
        dexName: p.dexName,
        priceUsd: p.priceUsd,
        change24h: p.change24h,
        volume24hUsd: p.volume24hUsd,
        reserveUsd: p.reserveUsd,
      };
    });
  } catch {
    return [];
  }
}

// ============================================================================
// AGENT 1: TOKEN DUE-DILIGENCE AGENT (DD-01)
// ============================================================================
export async function runDueDiligenceAgent(query: string): Promise<DueDiligenceReport> {
  const evidence: EvidenceItem[] = [];
  const trace: AgentTraceStep[] = [];
  let mcpVersion: string | null = null;

  // Step 1: CoinGecko MCP Live Market Benchmark (SOL reference price via real MCP execute!)
  const mcpBench = await callCoinGeckoMcpExecute(
    "async function run(client) { return await client.simple.price.get({ ids: 'solana', vs_currencies: 'usd', include_24hr_change: true }); }"
  );
  if (mcpBench.serverVersion) mcpVersion = mcpBench.serverVersion;

  let solPriceRef = 0;
  let solChangeRef = 0;
  if (mcpBench.ok && mcpBench.data && typeof mcpBench.data === "object") {
    const solObj = (mcpBench.data as { solana?: { usd?: number; usd_24h_change?: number } }).solana;
    solPriceRef = Number(solObj?.usd || 0);
    solChangeRef = Number(solObj?.usd_24h_change || 0);
    evidence.push({
      id: "E1",
      label: "Solana Market Benchmark (CoinGecko MCP)",
      transport: "CoinGecko MCP",
      endpoint: `${mcpBench.endpoint} → tools/call(execute)`,
      timestamp: new Date().toISOString(),
      durationMs: mcpBench.durationMs,
      summary: `Live SOL benchmark via CoinGecko MCP: ${formatUsd(solPriceRef, false)} (${formatPct(solChangeRef)} 24h)`,
      rawPreview: mcpBench.data,
    });
    trace.push({
      step: 1,
      title: "CoinGecko MCP Session & SOL Macro Benchmark",
      tool: "mcp.tools/call(execute)",
      transport: "CoinGecko MCP",
      status: "verified",
      durationMs: mcpBench.durationMs,
      detail: `SOL = ${formatUsd(solPriceRef, false)} (${formatPct(solChangeRef)} 24h) via ${mcpVersion}`,
      evidenceId: "E1",
    });
  } else {
    const restSol = await cgRestFetch<{ solana?: { usd?: number; usd_24h_change?: number } }>(
      "/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true",
      60_000
    );
    solPriceRef = Number(restSol.data?.solana?.usd || 0);
    solChangeRef = Number(restSol.data?.solana?.usd_24h_change || 0);
    evidence.push({
      id: "E1",
      label: "Solana Market Benchmark (REST Fallback)",
      transport: "CoinGecko API",
      endpoint: restSol.endpoint,
      timestamp: new Date().toISOString(),
      durationMs: restSol.durationMs,
      summary: `Live SOL benchmark: ${formatUsd(solPriceRef, false)} (${formatPct(solChangeRef)} 24h)`,
      rawPreview: restSol.data,
    });
    trace.push({
      step: 1,
      title: "SOL Macro Benchmark (MCP Fallback → REST)",
      tool: "GET /simple/price",
      transport: "CoinGecko API",
      status: "fallback",
      durationMs: restSol.durationMs,
      detail: `SOL = ${formatUsd(solPriceRef, false)} (${formatPct(solChangeRef)} 24h)`,
      evidenceId: "E1",
    });
  }

  // Step 2: Resolve Solana Pool & On-Chain Market Metrics
  const resolved = await resolveSolanaPool(query);
  const pool = resolved.pool;
  evidence.push({
    id: "E2",
    label: `Solana Pool Telemetry (${pool.poolName})`,
    transport: "CoinGecko API",
    endpoint: resolved.endpoint,
    timestamp: resolved.fetchedAt,
    durationMs: resolved.durationMs,
    summary: `${resolved.stale ? "[STALE CACHE] " : ""}${pool.poolName} on ${pool.dexName}: Price ${formatUsd(pool.priceUsd, false)}, Reserve ${formatUsd(pool.reserveUsd)}, 24h Vol ${formatUsd(pool.volume24hUsd)}, Age ${formatAge(pool.ageHours)}, Buy Flow ${pool.buyPressurePct}%`,
    rawPreview: {
      staleCache: resolved.stale,
      poolAddress: pool.poolAddress,
      baseAddress: pool.baseAddress,
      dexName: pool.dexName,
      priceUsd: pool.priceUsd,
      reserveUsd: pool.reserveUsd,
      volume24hUsd: pool.volume24hUsd,
      fdvUsd: pool.fdvUsd,
      change24h: pool.change24h,
      uniqueTraders24h: pool.uniqueTraders24h,
      buyPressurePct: pool.buyPressurePct,
    },
  });
  trace.push({
    step: 2,
    title: "Resolve Target Pool & Liquidity Profile",
    tool: "CoinGecko On-Chain Pool Lookup",
    transport: "CoinGecko API",
    status: resolved.stale ? "fallback" : "verified",
    durationMs: resolved.durationMs,
    detail: `Resolved ${pool.poolName} (${pool.dexName}) • Liq ${formatUsd(pool.reserveUsd)} • Vol ${formatUsd(pool.volume24hUsd)}`,
    evidenceId: "E2",
  });

  // Step 3, 4, 5, 6 in parallel: OHLCV, 300-Trade Wash Forensics, Solana Mainnet RPC Mint Audit, and Analyst Pro Top Holders
  const [ohlcvRes, tradesRes, rpcRes, holdersRes] = await Promise.all([
    cgRestFetch<RawOhlcv>(
      `/onchain/networks/solana/pools/${pool.poolAddress}/ohlcv/hour?aggregate=1&limit=48`,
      90_000
    ).catch(() => ({ data: { data: { attributes: { ohlcv_list: [] } } }, durationMs: 0, endpoint: "ohlcv" })),
    cgRestFetch<RawTrades>(
      `/onchain/networks/solana/pools/${pool.poolAddress}/trades`,
      60_000
    ).catch(() => ({ data: { data: [] }, durationMs: 0, endpoint: "trades" })),
    inspectSolanaMintRpc(pool.baseAddress),
    process.env.COINGECKO_API_TIER === "pro"
      ? cgRestFetch<{
          data?: {
            attributes?: {
              holders?: { rank?: number; address?: string; label?: string | null; percentage?: string; amount?: string }[];
            };
          };
        }>(
          `/onchain/networks/solana/tokens/${pool.baseAddress}/top_holders?holders=10`,
          120_000
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  // Process OHLCV
  const rawCandles = ohlcvRes.data?.data?.attributes?.ohlcv_list || [];
  const candles = [...rawCandles].reverse().map(([ts, , , , c, v]) => ({
    label: new Date(ts * 1000).toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }),
    close: Number(c || 0),
    volume: Number(v || 0),
  }));
  const highs = rawCandles.map((c) => Number(c[2] || 0)).filter((x) => x > 0);
  const lows = rawCandles.map((c) => Number(c[3] || 0)).filter((x) => x > 0);
  const maxHigh = highs.length ? Math.max(...highs) : pool.priceUsd;
  const minLow = lows.length ? Math.min(...lows) : pool.priceUsd;
  const rangePct = minLow > 0 ? Math.round(((maxHigh - minLow) / minLow) * 1000) / 10 : 0;

  evidence.push({
    id: "E3",
    label: "48h Hourly OHLCV Volatility Profile",
    transport: "CoinGecko API",
    endpoint: ohlcvRes.endpoint,
    timestamp: new Date().toISOString(),
    durationMs: ohlcvRes.durationMs,
    summary: `${candles.length} hourly candles: High ${formatUsd(maxHigh, false)}, Low ${formatUsd(minLow, false)}, 48h High-Low Swing ${rangePct}%`,
    rawPreview: { candlesCount: candles.length, maxHigh, minLow, rangePct, latest3: candles.slice(-3) },
  });
  trace.push({
    step: 3,
    title: "Analyze 48h OHLCV Price Volatility",
    tool: "GET /onchain/.../ohlcv/hour",
    transport: "CoinGecko API",
    status: "verified",
    durationMs: ohlcvRes.durationMs,
    detail: `${candles.length} hourly candles • 48h swing ${rangePct}%`,
    evidenceId: "E3",
  });

  // Process Trade Forensics
  const rawTrades = tradesRes.data?.data || [];
  const walletVol = new Map<string, number>();
  let totalSampleVol = 0;
  let anomalousTrades = 0;
  for (const t of rawTrades) {
    const a = t.attributes;
    if (!a) continue;
    const v = Number(a.volume_in_usd || 0);
    if (a.is_anomalous) anomalousTrades += 1;
    if (Number.isFinite(v) && v > 0) {
      totalSampleVol += v;
      const w = a.tx_from_address || "unknown";
      walletVol.set(w, (walletVol.get(w) || 0) + v);
    }
  }
  const sampledTrades = rawTrades.length;
  const uniqueWallets = walletVol.size;
  const sortedWallets = Array.from(walletVol.entries()).sort((a, b) => b[1] - a[1]);
  const top3Vol = sortedWallets.slice(0, 3).reduce((s, [, v]) => s + v, 0);
  const top3WalletSharePct =
    totalSampleVol > 0 ? Math.round((top3Vol / totalSampleVol) * 1000) / 10 : 0;
  const walletRatio = sampledTrades > 0 ? (uniqueWallets / sampledTrades) * 100 : 50;
  const organicScore = Math.max(
    10,
    Math.min(
      98,
      Math.round(55 + Math.min(40, walletRatio * 0.6) - Math.max(0, (top3WalletSharePct - 20) * 0.7) - anomalousTrades * 2)
    )
  );

  evidence.push({
    id: "E4",
    label: "On-Chain Trade Tape & Wash-Risk Audit",
    transport: "CoinGecko API",
    endpoint: tradesRes.endpoint,
    timestamp: new Date().toISOString(),
    durationMs: tradesRes.durationMs,
    summary: `Audited ${sampledTrades} live trades across ${uniqueWallets} unique wallets: Top-3 wallets control ${top3WalletSharePct}% of volume, ${anomalousTrades} anomalous trades, Organic Score ${organicScore}/100`,
    rawPreview: {
      sampledTrades,
      uniqueWallets,
      top3WalletSharePct,
      anomalousTrades,
      organicScore,
      topWallets: sortedWallets.slice(0, 3).map(([wallet, volUsd]) => ({ wallet, volUsd: Math.round(volUsd) })),
    },
  });
  trace.push({
    step: 4,
    title: "Audit On-Chain Order Flow & Wallet Concentration",
    tool: "GET /onchain/.../trades",
    transport: "CoinGecko API",
    status: "verified",
    durationMs: tradesRes.durationMs,
    detail: `${sampledTrades} trades • ${uniqueWallets} wallets • Top-3 share ${top3WalletSharePct}% • Organic ${organicScore}/100`,
    evidenceId: "E4",
  });

  // Process Solana Mainnet RPC Mint Audit
  evidence.push({
    id: "E5",
    label: "Solana Mainnet RPC Mint Authority Audit",
    transport: "Solana RPC",
    endpoint: "Solana Mainnet-Beta getAccountInfo(jsonParsed)",
    timestamp: new Date().toISOString(),
    durationMs: rpcRes.durationMs,
    summary: rpcRes.verified
      ? `Mint Authority: ${rpcRes.mintRevoked ? "REVOKED" : "ACTIVE"} | Freeze Authority: ${rpcRes.freezeRevoked ? "REVOKED" : "ACTIVE"} | Standard: ${rpcRes.isToken2022 ? "Token-2022" : "SPL Token"}`
      : "Solana RPC account inspection unavailable for this mint",
    rawPreview: rpcRes.raw,
  });
  trace.push({
    step: 5,
    title: "Verify Mint & Freeze Authorities on Solana Mainnet",
    tool: "Solana RPC getAccountInfo",
    transport: "Solana RPC",
    status: rpcRes.verified ? "verified" : "fallback",
    durationMs: rpcRes.durationMs,
    detail: rpcRes.verified
      ? `Mint ${rpcRes.mintRevoked ? "Revoked ✓" : "ACTIVE ⚠️"} • Freeze ${rpcRes.freezeRevoked ? "Revoked ✓" : "ACTIVE ⚠️"}`
      : "RPC fallback",
    evidenceId: "E5",
  });

  // Optional Step 6 (Unlocked on CoinGecko Analyst Pro tier): Top-10 On-Chain Holder Concentration
  const topHoldersList = holdersRes?.data?.data?.attributes?.holders || [];
  const top10HolderPct =
    topHoldersList.length > 0
      ? Math.round(
          topHoldersList.reduce((s, h) => s + Number(h.percentage || 0), 0) * 10
        ) / 10
      : null;

  if (holdersRes && topHoldersList.length > 0 && top10HolderPct !== null) {
    evidence.push({
      id: "E6",
      label: "Top-10 Token Holder Concentration (CoinGecko Analyst Pro)",
      transport: "CoinGecko API",
      endpoint: holdersRes.endpoint,
      timestamp: new Date().toISOString(),
      durationMs: holdersRes.durationMs,
      summary: `Top 10 wallets hold ${top10HolderPct}% of ${pool.baseSymbol} supply (#1 holder: ${Number(topHoldersList[0]?.percentage || 0).toFixed(1)}%)`,
      rawPreview: topHoldersList.slice(0, 5),
    });
    trace.push({
      step: 6,
      title: "Audit Top-10 Holder Concentration (Analyst Pro)",
      tool: "GET /onchain/.../top_holders",
      transport: "CoinGecko API",
      status: "verified",
      durationMs: holdersRes.durationMs,
      detail: `Top 10 holders control ${top10HolderPct}% of supply`,
      evidenceId: "E6",
    });
  }

  // Compute transparent Risk Score (0-100, higher = safer)
  let score = 0;
  score += pool.reserveUsd >= 250_000 ? 30 : pool.reserveUsd >= 50_000 ? 22 : pool.reserveUsd >= 20_000 ? 14 : 5;
  score += (pool.ageHours ?? 0) >= 168 ? 15 : (pool.ageHours ?? 0) >= 24 ? 10 : 4;
  score += Math.round((organicScore / 100) * 25);
  if (rpcRes.verified) {
    if (rpcRes.mintRevoked) score += 15;
    if (rpcRes.freezeRevoked) score += 15;
  } else {
    score += 10;
  }
  const riskScore = Math.max(5, Math.min(100, score));
  const verdict: DueDiligenceReport["verdict"] =
    riskScore >= 72
      ? "APPROVE (LOW RISK)"
      : riskScore >= 48
      ? "CAUTION (MODERATE RISK)"
      : "REJECT (HIGH RISK)";

  const claims: CitedClaim[] = [
    {
      heading: "Liquidity & Market Depth",
      text: `${pool.poolName} holds ${formatUsd(pool.reserveUsd)} in on-chain reserves on ${pool.dexName} with ${formatUsd(pool.volume24hUsd)} in 24h volume and ${pool.uniqueTraders24h.toLocaleString()} unique traders (pool age: ${formatAge(pool.ageHours)}).`,
      severity: pool.reserveUsd >= 100_000 ? "positive" : pool.reserveUsd >= 25_000 ? "warning" : "critical",
      evidenceIds: ["E2"],
    },
    {
      heading: "Solana On-Chain Token Security",
      text: rpcRes.verified
        ? `Solana Mainnet RPC confirms Mint Authority is ${rpcRes.mintRevoked ? "REVOKED" : "ACTIVE (supply inflation risk)"} and Freeze Authority is ${rpcRes.freezeRevoked ? "REVOKED" : "ACTIVE (wallet freeze risk)"} under ${rpcRes.isToken2022 ? "Token-2022" : "SPL Token"}.`
        : "Mint authority verification could not be confirmed from public RPC.",
      severity:
        rpcRes.verified && rpcRes.mintRevoked && rpcRes.freezeRevoked
          ? "positive"
          : rpcRes.verified
          ? "critical"
          : "warning",
      evidenceIds: ["E5"],
    },
    {
      heading: "Order-Flow & Wash-Trade Forensics",
      text: `Across ${sampledTrades} sampled trades (${uniqueWallets} unique wallets), Top-3 wallets account for ${top3WalletSharePct}% of volume with ${anomalousTrades} anomalous trades flagged (Organic Score: ${organicScore}/100).`,
      severity: organicScore >= 68 ? "positive" : organicScore >= 45 ? "warning" : "critical",
      evidenceIds: ["E4"],
    },
    {
      heading: "Relative Performance vs. SOL Benchmark",
      text: `${pool.baseSymbol} moved ${formatPct(pool.change24h)} over 24h (48h swing ${rangePct}%) while SOL moved ${formatPct(solChangeRef)} at ${formatUsd(solPriceRef, false)}.`,
      severity: "neutral",
      evidenceIds: ["E1", "E2", "E3"],
    },
    ...(top10HolderPct !== null
      ? [
          {
            heading: "Top-10 Holder Concentration (Analyst Pro)",
            text: `CoinGecko Analyst Pro on-chain holder analytics show the top 10 wallets hold ${top10HolderPct}% of ${pool.baseSymbol} supply (largest single holder: ${Number(topHoldersList[0]?.percentage || 0).toFixed(1)}%).`,
            severity: (top10HolderPct <= 35 ? "positive" : top10HolderPct <= 60 ? "warning" : "critical") as CitedClaim["severity"],
            evidenceIds: ["E6"],
          },
        ]
      : []),
  ];

  const deterministicFallback = `${verdict} (${riskScore}/100): ${pool.poolName} on ${pool.dexName} trades at ${formatUsd(pool.priceUsd, false)} with ${formatUsd(pool.reserveUsd)} reserve and ${formatUsd(pool.volume24hUsd)} 24h volume [#E2]. Trade forensics score ${organicScore}/100 organic (Top-3 wallets: ${top3WalletSharePct}%) [#E4], and Solana RPC shows Mint ${rpcRes.mintRevoked ? "Revoked" : "Active"} / Freeze ${rpcRes.freezeRevoked ? "Revoked" : "Active"} [#E5].`;

  const synth = await synthesizeGroundedSummary({
    agentRole: "Token Due-Diligence Agent (DD-01)",
    deterministicFallback,
    evidence,
  });

  return {
    agentId: "DD-01",
    generatedAt: new Date().toISOString(),
    synthesisEngine: synth.engine,
    mcpServerVersion: mcpVersion,
    target: {
      query,
      poolName: pool.poolName,
      poolAddress: pool.poolAddress,
      baseSymbol: pool.baseSymbol,
      baseName: pool.baseName,
      baseAddress: pool.baseAddress,
      dexName: pool.dexName,
      priceUsd: pool.priceUsd,
      priceChange24h: pool.change24h,
      reserveUsd: pool.reserveUsd,
      volume24hUsd: pool.volume24hUsd,
      fdvUsd: pool.fdvUsd,
      ageHours: pool.ageHours,
      uniqueTraders24h: pool.uniqueTraders24h,
      buyPressurePct: pool.buyPressurePct,
    },
    verdict,
    riskScore,
    executiveSummary: synth.text,
    claims,
    solanaAudit: {
      mintRevoked: rpcRes.mintRevoked,
      freezeRevoked: rpcRes.freezeRevoked,
      isToken2022: rpcRes.isToken2022,
      decimals: rpcRes.decimals,
      supplyUi: rpcRes.supplyUi,
      verified: rpcRes.verified,
    },
    tradeForensics: {
      sampledTrades,
      uniqueWallets,
      top3WalletSharePct,
      anomalousTrades,
      organicScore,
    },
    candles,
    trace,
    evidence,
  };
}

// ============================================================================
// AGENT 2: "WHY DID IT MOVE?" FORENSIC AGENT (MOVE-02)
// ============================================================================
export async function runWhyMovedAgent(query?: string): Promise<WhyMovedReport> {
  const evidence: EvidenceItem[] = [];
  const trace: AgentTraceStep[] = [];
  let mcpVersion: string | null = null;

  // Step 1: Resolve target mover (or auto-pick top volatile trending Solana pool!)
  let pool;
  if (query && query.trim()) {
    const res = await resolveSolanaPool(query);
    pool = res.pool;
    evidence.push({
      id: "E1",
      label: `Target Mover Snapshot (${pool.poolName})`,
      transport: "CoinGecko API",
      endpoint: res.endpoint,
      timestamp: new Date().toISOString(),
      durationMs: res.durationMs,
      summary: `${pool.poolName}: 1h ${formatPct(pool.change1h)}, 6h ${formatPct(pool.change6h)}, 24h ${formatPct(pool.change24h)} | 1h Vol ${formatUsd(pool.volume1hUsd)} vs 24h Vol ${formatUsd(pool.volume24hUsd)}`,
      rawPreview: {
        poolName: pool.poolName,
        priceUsd: pool.priceUsd,
        change1h: pool.change1h,
        change6h: pool.change6h,
        change24h: pool.change24h,
        volume1hUsd: pool.volume1hUsd,
        volume24hUsd: pool.volume24hUsd,
        buys1h: pool.buys1h,
        sells1h: pool.sells1h,
      },
    });
    trace.push({
      step: 1,
      title: "Resolve Target Solana Mover Telemetry",
      tool: "CoinGecko On-Chain Pool Lookup",
      transport: "CoinGecko API",
      status: "verified",
      durationMs: res.durationMs,
      detail: `${pool.poolName} • 24h ${formatPct(pool.change24h)} • 1h ${formatPct(pool.change1h)}`,
      evidenceId: "E1",
    });
  } else {
    const trending = await cgRestFetch<{ data?: RawPool[]; included?: RawIncluded[] }>(
      "/onchain/networks/solana/trending_pools?page=1&include=base_token,quote_token,dex",
      60_000
    );
    const normalized = (trending.data?.data || [])
      .map((r) => normalizeRawPool(r, trending.data.included))
      .filter((p) => !p.poolName.toUpperCase().startsWith("SOL / USDC"));
    normalized.sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h));
    pool = normalized[0];
    if (!pool) throw new Error("No live trending Solana pools available right now.");

    evidence.push({
      id: "E1",
      label: `Auto-Detected Top Mover (${pool.poolName})`,
      transport: "CoinGecko API",
      endpoint: trending.endpoint,
      timestamp: new Date().toISOString(),
      durationMs: trending.durationMs,
      summary: `Auto-selected highest-magnitude Solana mover: ${pool.poolName} (${formatPct(pool.change24h)} 24h, ${formatPct(pool.change1h)} 1h, Vol ${formatUsd(pool.volume24hUsd)})`,
      rawPreview: {
        selected: pool.poolName,
        change24h: pool.change24h,
        change1h: pool.change1h,
        volume24hUsd: pool.volume24hUsd,
        reserveUsd: pool.reserveUsd,
      },
    });
    trace.push({
      step: 1,
      title: "Auto-Scan Trending Solana Movers",
      tool: "GET /onchain/networks/solana/trending_pools",
      transport: "CoinGecko API",
      status: "verified",
      durationMs: trending.durationMs,
      detail: `Selected top mover ${pool.poolName} (${formatPct(pool.change24h)} 24h)`,
      evidenceId: "E1",
    });
  }

  // Step 2: Parallel fetch Trades + OHLCV + CoinGecko MCP Sector/Global Context
  const [tradesRes, ohlcvRes, mcpCatRes] = await Promise.all([
    cgRestFetch<RawTrades>(
      `/onchain/networks/solana/pools/${pool.poolAddress}/trades`,
      60_000
    ).catch(() => ({ data: { data: [] }, durationMs: 0, endpoint: "trades" })),
    cgRestFetch<RawOhlcv>(
      `/onchain/networks/solana/pools/${pool.poolAddress}/ohlcv/hour?aggregate=1&limit=24`,
      60_000
    ).catch(() => ({ data: { data: { attributes: { ohlcv_list: [] } } }, durationMs: 0, endpoint: "ohlcv" })),
    callCoinGeckoMcpExecute(
      "async function run(client) { const cats = await client.coins.categories.get({ order: 'market_cap_desc' }); return cats.filter(c => ['solana-meme-coins','pump-fun','ai-agents','depin','decentralized-finance-defi'].includes(c.id)).map(c => ({ id: c.id, name: c.name, change24h: c.market_cap_change_24h })); }"
    ),
  ]);

  if (mcpCatRes.serverVersion) mcpVersion = mcpCatRes.serverVersion;

  // Whale trade proofs
  const whaleTrades: WhaleTradeProof[] = (tradesRes.data?.data || [])
    .map((t) => ({
      txHash: t.attributes?.tx_hash || "",
      timestamp: t.attributes?.block_timestamp || "",
      kind: (t.attributes?.kind === "buy" ? "buy" : "sell") as "buy" | "sell",
      volumeUsd: Number(t.attributes?.volume_in_usd || 0),
      wallet: t.attributes?.tx_from_address || "",
      isAnomalous: Boolean(t.attributes?.is_anomalous),
    }))
    .sort((a, b) => b.volumeUsd - a.volumeUsd)
    .slice(0, 8);

  const whaleBuyVol = whaleTrades.filter((w) => w.kind === "buy").reduce((s, w) => s + w.volumeUsd, 0);
  const whaleSellVol = whaleTrades.filter((w) => w.kind === "sell").reduce((s, w) => s + w.volumeUsd, 0);
  const largestTrade = whaleTrades[0];

  evidence.push({
    id: "E2",
    label: "Top Whale On-Chain Trades (Solscan Proofs)",
    transport: "CoinGecko API",
    endpoint: tradesRes.endpoint,
    timestamp: new Date().toISOString(),
    durationMs: tradesRes.durationMs,
    summary: `Top 8 whale orders: ${formatUsd(whaleBuyVol)} buys vs ${formatUsd(whaleSellVol)} sells. Largest single tx: ${largestTrade ? `${largestTrade.kind.toUpperCase()} ${formatUsd(largestTrade.volumeUsd)}` : "N/A"}`,
    rawPreview: whaleTrades.slice(0, 4),
  });
  trace.push({
    step: 2,
    title: "Extract Whale Order-Flow & Solscan Tx Proofs",
    tool: "GET /onchain/.../trades",
    transport: "CoinGecko API",
    status: "verified",
    durationMs: tradesRes.durationMs,
    detail: `Whale Buys ${formatUsd(whaleBuyVol)} vs Sells ${formatUsd(whaleSellVol)}`,
    evidenceId: "E2",
  });

  // Sector Context (MCP first, REST fallback)
  let sectorContext: { name: string; change24h: number }[] = [];
  if (mcpCatRes.ok && Array.isArray(mcpCatRes.data) && mcpCatRes.data.length) {
    sectorContext = (mcpCatRes.data as { name: string; change24h?: number }[]).map((c) => ({
      name: c.name,
      change24h: Math.round(Number(c.change24h || 0) * 100) / 100,
    }));
    evidence.push({
      id: "E3",
      label: "Solana Sector Rotation Context (CoinGecko MCP)",
      transport: "CoinGecko MCP",
      endpoint: `${mcpCatRes.endpoint} → tools/call(execute)`,
      timestamp: new Date().toISOString(),
      durationMs: mcpCatRes.durationMs,
      summary: sectorContext.map((s) => `${s.name}: ${formatPct(s.change24h)}`).join(" | "),
      rawPreview: sectorContext,
    });
    trace.push({
      step: 3,
      title: "Correlate Move Against Solana Sector Momentum",
      tool: "mcp.tools/call(execute → categories)",
      transport: "CoinGecko MCP",
      status: "verified",
      durationMs: mcpCatRes.durationMs,
      detail: `Loaded ${sectorContext.length} Solana sectors via CoinGecko MCP`,
      evidenceId: "E3",
    });
  } else {
    const restCats = await cgRestFetch<
      { id: string; name: string; market_cap_change_24h?: number }[]
    >("/coins/categories?order=market_cap_desc", 180_000).catch(() => ({
      data: [],
      durationMs: 0,
      endpoint: "/coins/categories",
    }));
    sectorContext = (restCats.data || [])
      .filter((c) =>
        ["solana-meme-coins", "pump-fun", "ai-agents", "depin", "decentralized-finance-defi"].includes(
          c.id
        )
      )
      .map((c) => ({
        name: c.name,
        change24h: Math.round(Number(c.market_cap_change_24h || 0) * 100) / 100,
      }));
    evidence.push({
      id: "E3",
      label: "Solana Sector Rotation Context (REST Fallback)",
      transport: "CoinGecko API",
      endpoint: restCats.endpoint,
      timestamp: new Date().toISOString(),
      durationMs: restCats.durationMs,
      summary: sectorContext.map((s) => `${s.name}: ${formatPct(s.change24h)}`).join(" | "),
      rawPreview: sectorContext,
    });
    trace.push({
      step: 3,
      title: "Correlate Move Against Solana Sector Momentum",
      tool: "GET /coins/categories",
      transport: "CoinGecko API",
      status: "fallback",
      durationMs: restCats.durationMs,
      detail: `Loaded ${sectorContext.length} Solana sectors via REST`,
      evidenceId: "E3",
    });
  }

  const rawCandles = ohlcvRes.data?.data?.attributes?.ohlcv_list || [];
  const candles = [...rawCandles].reverse().map(([ts, , , , c, v]) => ({
    label: new Date(ts * 1000).toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }),
    close: Number(c || 0),
    volume: Number(v || 0),
  }));

  const moveDirection: WhyMovedReport["moveDirection"] =
    pool.change24h >= 5 || pool.change1h >= 3
      ? "SURGING"
      : pool.change24h <= -5 || pool.change1h <= -3
      ? "DUMPING"
      : "CHOPPY / FLAT";

  const avgHourlyVol = pool.volume24hUsd / 24;
  const volSpikeRatio = avgHourlyVol > 0 ? Math.round((pool.volume1hUsd / avgHourlyVol) * 10) / 10 : 1;

  const primaryCatalyst =
    moveDirection === "SURGING" && whaleBuyVol > whaleSellVol
      ? `Whale Buy Imbalance (${formatUsd(whaleBuyVol)} whale buys vs ${formatUsd(whaleSellVol)} sells) driving ${formatPct(pool.change24h)} rally`
      : moveDirection === "DUMPING" && whaleSellVol >= whaleBuyVol
      ? `Heavy Whale Distribution (${formatUsd(whaleSellVol)} top sells) amid broader sector weakness`
      : volSpikeRatio >= 2
      ? `Acute ${volSpikeRatio}x 1-Hour Volume Burst (${formatUsd(pool.volume1hUsd)}/h vs ${formatUsd(avgHourlyVol)}/h avg)`
      : `Order-Flow Rotation (${pool.buyPressurePct}% 24h buy ratio across ${pool.uniqueTraders24h} traders)`;

  const claims: CitedClaim[] = [
    {
      heading: "Price & Volume Acceleration",
      text: `${pool.poolName} shifted ${formatPct(pool.change1h)} (1h), ${formatPct(pool.change6h)} (6h), and ${formatPct(pool.change24h)} (24h). Current 1h volume (${formatUsd(pool.volume1hUsd)}) is running at ${volSpikeRatio}x its 24h hourly average.`,
      severity: moveDirection === "SURGING" ? "positive" : moveDirection === "DUMPING" ? "critical" : "neutral",
      evidenceIds: ["E1"],
    },
    {
      heading: "Whale Tape Attribution",
      text: `Top 8 on-chain trades show ${formatUsd(whaleBuyVol)} in whale buys vs ${formatUsd(whaleSellVol)} in sells. Largest recorded swap: ${largestTrade ? `${largestTrade.kind.toUpperCase()} of ${formatUsd(largestTrade.volumeUsd)}` : "None"}.`,
      severity: whaleBuyVol >= whaleSellVol ? "positive" : "warning",
      evidenceIds: ["E2"],
    },
    {
      heading: "Broader Solana Sector Context",
      text: sectorContext.length
        ? `Solana sectors over 24h: ${sectorContext.map((s) => `${s.name} (${formatPct(s.change24h)})`).join(", ")}.`
        : "Sector benchmark comparison loaded from CoinGecko categories.",
      severity: "neutral",
      evidenceIds: ["E3"],
    },
  ];

  const deterministicFallback = `${pool.poolName} is ${moveDirection} (${formatPct(pool.change24h)} 24h, ${formatPct(pool.change1h)} 1h) [#E1]. Primary driver: ${primaryCatalyst} [#E2], occurring alongside Solana sector shifts (${sectorContext.slice(0, 2).map((s) => `${s.name} ${formatPct(s.change24h)}`).join(", ")}) [#E3].`;

  const synth = await synthesizeGroundedSummary({
    agentRole: '"Why Did It Move?" Forensic Agent (MOVE-02)',
    deterministicFallback,
    evidence,
  });

  return {
    agentId: "MOVE-02",
    generatedAt: new Date().toISOString(),
    synthesisEngine: synth.engine,
    mcpServerVersion: mcpVersion,
    target: {
      poolName: pool.poolName,
      poolAddress: pool.poolAddress,
      baseSymbol: pool.baseSymbol,
      baseAddress: pool.baseAddress,
      dexName: pool.dexName,
      priceUsd: pool.priceUsd,
      change1h: pool.change1h,
      change6h: pool.change6h,
      change24h: pool.change24h,
      volume1hUsd: pool.volume1hUsd,
      volume24hUsd: pool.volume24hUsd,
      reserveUsd: pool.reserveUsd,
      buys1h: pool.buys1h,
      sells1h: pool.sells1h,
      buys24h: pool.buys24h,
      sells24h: pool.sells24h,
    },
    moveDirection,
    primaryCatalyst,
    executiveBrief: synth.text,
    claims,
    whaleTrades,
    sectorContext,
    candles,
    trace,
    evidence,
  };
}

// ============================================================================
// AGENT 3: SQUADS / SOLANA TREASURY POLICY AGENT (TREASURY-03)
// ============================================================================
export async function runTreasuryPolicyAgent(
  walletAddress: string,
  rawPolicy: TreasuryPolicyInput
): Promise<TreasuryPolicyReport> {
  const cleanWallet = walletAddress.trim();
  if (!isValidBase58SolanaAddress(cleanWallet)) {
    throw new SafeUserError("Please enter a valid base58 Solana wallet or Squads Vault address.", 400);
  }
  const policy: TreasuryPolicyInput = {
    minStablecoinPct: clampFiniteNumber(rawPolicy.minStablecoinPct, 30, 0, 100),
    maxSingleAssetPct: clampFiniteNumber(rawPolicy.maxSingleAssetPct, 40, 1, 100),
    minPoolLiquidityUsd: clampFiniteNumber(rawPolicy.minPoolLiquidityUsd, 25_000, 0, 1_000_000_000_000),
  };

  const evidence: EvidenceItem[] = [];
  const trace: AgentTraceStep[] = [];
  let mcpVersion: string | null = null;

  // Step 1: Read live SOL + SPL balances directly from Solana Mainnet RPC
  const onchain = await readSolanaWalletOnchain(cleanWallet);
  evidence.push({
    id: "E1",
    label: "Live Solana Mainnet Vault Holdings",
    transport: "Solana RPC",
    endpoint: "Solana Mainnet-Beta getBalance + getTokenAccountsByOwner",
    timestamp: new Date().toISOString(),
    durationMs: onchain.durationMs,
    summary: `Wallet holds ${onchain.solBalance.toFixed(4)} SOL + ${onchain.splTokens.length} non-zero SPL token accounts sampled on-chain`,
    rawPreview: onchain.rawSummary,
  });
  trace.push({
    step: 1,
    title: "Read Live SOL & SPL Balances from Solana RPC",
    tool: "Solana RPC getTokenAccountsByOwner",
    transport: "Solana RPC",
    status: "verified",
    durationMs: onchain.durationMs,
    detail: `${onchain.solBalance.toFixed(4)} SOL + ${onchain.splTokens.length} SPL accounts`,
    evidenceId: "E1",
  });

  // Step 2: Fetch SOL price via CoinGecko MCP + SPL token prices via CoinGecko Onchain API
  const splMints = onchain.splTokens.map((t) => t.mint).filter(isValidBase58SolanaAddress);
  const [mcpSol, splPricesRes] = await Promise.all([
    callCoinGeckoMcpExecute(
      "async function run(client) { return await client.simple.price.get({ ids: 'solana', vs_currencies: 'usd', include_24hr_change: true }); }"
    ),
    splMints.length > 0
      ? cgRestFetch<{
          data?: { attributes?: { token_prices?: Record<string, string | null> } };
        }>(
          `/onchain/simple/networks/solana/token_price/${splMints.join(",")}`,
          60_000
        ).catch(() => ({
          data: { data: { attributes: { token_prices: {} } } },
          durationMs: 0,
          endpoint: "token_price",
          stale: true,
          fetchedAt: new Date().toISOString(),
        }))
      : Promise.resolve({
          data: { data: { attributes: { token_prices: {} } } },
          durationMs: 0,
          endpoint: "token_price",
          stale: false,
          fetchedAt: new Date().toISOString(),
        }),
  ]);

  if (mcpSol.serverVersion) mcpVersion = mcpSol.serverVersion;

  let solPriceUsd = 0;
  let solChange24h: number | null = null;
  if (mcpSol.ok && mcpSol.data && typeof mcpSol.data === "object") {
    const solObj = (mcpSol.data as { solana?: { usd?: number; usd_24h_change?: number } }).solana;
    solPriceUsd = Number(solObj?.usd || 0);
    solChange24h = solObj?.usd_24h_change !== undefined ? Number(solObj.usd_24h_change) : null;
    evidence.push({
      id: "E2",
      label: "Live SOL Valuation (CoinGecko MCP)",
      transport: "CoinGecko MCP",
      endpoint: `${mcpSol.endpoint} → tools/call(execute)`,
      timestamp: new Date().toISOString(),
      durationMs: mcpSol.durationMs,
      summary: `SOL = ${formatUsd(solPriceUsd, false)} (${formatPct(solChange24h)} 24h)`,
      rawPreview: mcpSol.data,
    });
    trace.push({
      step: 2,
      title: "Price Native SOL via CoinGecko MCP",
      tool: "mcp.tools/call(execute)",
      transport: "CoinGecko MCP",
      status: "verified",
      durationMs: mcpSol.durationMs,
      detail: `SOL = ${formatUsd(solPriceUsd, false)}`,
      evidenceId: "E2",
    });
  } else {
    const restSol = await cgRestFetch<{ solana?: { usd?: number; usd_24h_change?: number } }>(
      "/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true",
      60_000
    );
    solPriceUsd = Number(restSol.data?.solana?.usd || 0);
    solChange24h = restSol.data?.solana?.usd_24h_change ?? null;
    evidence.push({
      id: "E2",
      label: "Live SOL Valuation (REST Fallback)",
      transport: "CoinGecko API",
      endpoint: restSol.endpoint,
      timestamp: new Date().toISOString(),
      durationMs: restSol.durationMs,
      summary: `SOL = ${formatUsd(solPriceUsd, false)} (${formatPct(solChange24h)} 24h)`,
      rawPreview: restSol.data,
    });
    trace.push({
      step: 2,
      title: "Price Native SOL (MCP Fallback → REST)",
      tool: "GET /simple/price",
      transport: "CoinGecko API",
      status: "fallback",
      durationMs: restSol.durationMs,
      detail: `SOL = ${formatUsd(solPriceUsd, false)}`,
      evidenceId: "E2",
    });
  }

  const priceMap: Record<string, string | null> =
    (splPricesRes.data?.data?.attributes?.token_prices as Record<string, string | null> | undefined) ||
    {};
  evidence.push({
    id: "E3",
    label: "Live SPL Token USD Valuation (CoinGecko On-Chain)",
    transport: "CoinGecko API",
    endpoint: splPricesRes.endpoint,
    timestamp: splPricesRes.fetchedAt,
    durationMs: splPricesRes.durationMs,
    summary: `${splPricesRes.stale ? "[STALE/FALLBACK] " : ""}Priced ${Object.values(priceMap).filter(Boolean).length} of ${splMints.length} SPL mints directly via CoinGecko Solana on-chain price oracle`,
    rawPreview: priceMap,
  });
  trace.push({
    step: 3,
    title: "Value All SPL Holdings via CoinGecko On-Chain Oracle",
    tool: "GET /onchain/simple/networks/solana/token_price",
    transport: "CoinGecko API",
    status: splPricesRes.stale ? "fallback" : "verified",
    durationMs: splPricesRes.durationMs,
    detail: `Priced ${Object.values(priceMap).filter(Boolean).length} SPL tokens`,
    evidenceId: "E3",
  });

  // Assemble Holdings
  const rawHoldings: Omit<TreasuryHolding, "allocationPct">[] = [];
  if (onchain.solBalance > 0) {
    rawHoldings.push({
      mint: SOL_MINT,
      symbol: "SOL",
      name: "Solana",
      decimals: 9,
      balanceUi: onchain.solBalance,
      priceUsd: solPriceUsd,
      valueUsd: onchain.solBalance * solPriceUsd,
      isStablecoin: false,
      priceChange24h: solChange24h,
    });
  }

  for (const t of onchain.splTokens) {
    const known = KNOWN_MINTS[t.mint];
    const pUsd = Number(priceMap[t.mint] || (known?.isStablecoin ? 1 : 0));
    const valueUsd = t.balanceUi * pUsd;
    if (valueUsd < 0.01 && !known) continue;
    rawHoldings.push({
      mint: t.mint,
      symbol: known?.symbol || `${t.mint.slice(0, 4)}…`,
      name: known?.name || `SPL Token (${t.mint.slice(0, 6)}…)`,
      decimals: t.decimals,
      balanceUi: t.balanceUi,
      priceUsd: pUsd,
      valueUsd,
      isStablecoin: Boolean(known?.isStablecoin),
      priceChange24h: null,
    });
  }

  const totalValueUsd = rawHoldings.reduce((s, h) => s + h.valueUsd, 0);
  const holdings: TreasuryHolding[] = rawHoldings
    .map((h) => ({
      ...h,
      allocationPct:
        totalValueUsd > 0 ? Math.round((h.valueUsd / totalValueUsd) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .slice(0, 15);

  const stableUsd = holdings.filter((h) => h.isStablecoin).reduce((s, h) => s + h.valueUsd, 0);
  const stablecoinPct =
    totalValueUsd > 0 ? Math.round((stableUsd / totalValueUsd) * 1000) / 10 : 0;

  const nonStableHoldings = holdings.filter((h) => !h.isStablecoin);
  const topVolatile = nonStableHoldings[0] || holdings[0];
  const topAssetSymbol = topVolatile?.symbol || "NONE";
  const topAssetPct = topVolatile?.allocationPct || 0;

  // Step 4: Policy Enforcement + Deterministic Rebalance Plan
  const policyChecks: PolicyCheckResult[] = [
    {
      rule: "Minimum Stablecoin Runway",
      threshold: `≥ ${policy.minStablecoinPct}% USDC/USDT`,
      actual: `${stablecoinPct.toFixed(1)}% (${formatUsd(stableUsd)})`,
      status: stablecoinPct >= policy.minStablecoinPct ? "PASS" : "BREACH",
      evidenceId: "E3",
    },
    {
      rule: "Single Non-Stable Asset Cap",
      threshold: `≤ ${policy.maxSingleAssetPct}% per volatile asset`,
      actual: `${topAssetSymbol} at ${topAssetPct.toFixed(1)}%`,
      status: topAssetPct <= policy.maxSingleAssetPct ? "PASS" : "BREACH",
      evidenceId: "E2",
    },
    {
      rule: "Treasury Minimum Scale",
      threshold: `≥ ${formatUsd(policy.minPoolLiquidityUsd)} tracked NAV`,
      actual: formatUsd(totalValueUsd),
      status: totalValueUsd >= policy.minPoolLiquidityUsd ? "PASS" : "BREACH",
      evidenceId: "E1",
    },
  ];

  const rebalanceOrders: RebalanceOrder[] = [];
  if (totalValueUsd > 0 && stablecoinPct < policy.minStablecoinPct && topVolatile && topVolatile.priceUsd > 0) {
    const deficitUsd = ((policy.minStablecoinPct - stablecoinPct) / 100) * totalValueUsd;
    const sellUsd = Math.min(deficitUsd, topVolatile.valueUsd * 0.9);
    const amountUi = Math.round((sellUsd / topVolatile.priceUsd) * 10000) / 10000;
    if (amountUi > 0) {
      rebalanceOrders.push({
        action: "SWAP",
        fromSymbol: topVolatile.symbol,
        fromMint: topVolatile.mint,
        toSymbol: "USDC",
        toMint: USDC_MINT,
        amountUi,
        estimatedUsd: Math.round(sellUsd * 100) / 100,
        reason: `Restore stablecoin runway from ${stablecoinPct.toFixed(1)}% to ${policy.minStablecoinPct}% target`,
        jupiterSwapUrl: `https://jup.ag/swap/${topVolatile.mint}-${USDC_MINT}`,
      });
    }
  } else if (
    totalValueUsd > 0 &&
    topVolatile &&
    topAssetPct > policy.maxSingleAssetPct &&
    topVolatile.priceUsd > 0
  ) {
    const rawExcessUsd = ((topAssetPct - policy.maxSingleAssetPct) / 100) * totalValueUsd;
    const excessUsd = Math.min(rawExcessUsd, topVolatile.valueUsd * 0.9);
    const amountUi = Math.round((excessUsd / topVolatile.priceUsd) * 10000) / 10000;
    if (amountUi > 0) {
      rebalanceOrders.push({
        action: "SWAP",
        fromSymbol: topVolatile.symbol,
        fromMint: topVolatile.mint,
        toSymbol: "USDC",
        toMint: USDC_MINT,
        amountUi,
        estimatedUsd: Math.round(excessUsd * 100) / 100,
        reason: `Trim ${topVolatile.symbol} concentration from ${topAssetPct.toFixed(1)}% down to ${policy.maxSingleAssetPct}% policy cap`,
        jupiterSwapUrl: `https://jup.ag/swap/${topVolatile.mint}-${USDC_MINT}`,
      });
    }
  }

  // Fetch live Jupiter Quote API route for any drafted rebalance order (with institutional TWAP tranche sizing)
  let liveQuoteEvidence: unknown = null;
  let liveQuoteDurationMs = 2;
  let liveQuoteEndpoint = "Deterministic Policy Engine → Squads v4 JSON";

  if (rebalanceOrders.length > 0 && topVolatile) {
    const ord = rebalanceOrders[0];
    const q = await fetchLiveJupiterQuote({
      inputMint: ord.fromMint,
      outputMint: ord.toMint,
      inputDecimals: topVolatile.decimals,
      totalAmountUi: ord.amountUi,
      estimatedTotalUsd: ord.estimatedUsd,
    });
    if (q) {
      ord.liveQuote = {
        trancheInputUi: q.trancheInputUi,
        trancheCount: q.trancheCount,
        quotedOutUsdc: q.quotedOutUsdc,
        priceImpactPct: q.priceImpactPct,
        routeLabels: q.routeLabels,
        slippageBps: q.slippageBps,
      };
      liveQuoteEvidence = q.rawPreview;
      liveQuoteDurationMs = q.durationMs;
      liveQuoteEndpoint = `${q.endpoint} (Jupiter Live Quote API)`;
    }
  }

  const breachCount = policyChecks.filter((p) => p.status === "BREACH").length;
  const overallStatus: TreasuryPolicyReport["overallStatus"] =
    breachCount === 0 ? "COMPLIANT" : breachCount === 1 ? "ACTION REQUIRED" : "CRITICAL BREACH";

  const squadsProposalJson = {
    schema: "squads-v4-treasury-rebalance-proposal/v1",
    generatedBy: "GeckoSentry Treasury Agent (TREASURY-03)",
    generatedAt: new Date().toISOString(),
    vaultAddress: cleanWallet,
    dataAttribution: "Powered by CoinGecko API + Solana Mainnet RPC + Jupiter Quote API",
    policyEvaluated: policy,
    navSnapshotUsd: Math.round(totalValueUsd * 100) / 100,
    proposedInstructions: rebalanceOrders.map((o, idx) => ({
      index: idx,
      program: "Jupiter Aggregator v6 (JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4)",
      action: o.action,
      inputMint: o.fromMint,
      outputMint: o.toMint,
      inputAmountUi: o.amountUi,
      estimatedValueUsd: o.estimatedUsd,
      jupiterLiveQuote: o.liveQuote || null,
      memo: o.reason,
    })),
  };

  evidence.push({
    id: "E4",
    label: liveQuoteEvidence
      ? "Live Jupiter Swap Route & Squads v4 Proposal"
      : "Squads v4 Rebalance Proposal Payload",
    transport: "Jupiter Quote",
    endpoint: liveQuoteEndpoint,
    timestamp: new Date().toISOString(),
    durationMs: liveQuoteDurationMs,
    summary:
      rebalanceOrders[0]?.liveQuote
        ? `Live Jupiter Quote: ${rebalanceOrders[0].liveQuote.trancheInputUi} ${rebalanceOrders[0].fromSymbol} → ${formatUsd(rebalanceOrders[0].liveQuote.quotedOutUsdc)} USDC (${rebalanceOrders[0].liveQuote.priceImpactPct}% impact via ${rebalanceOrders[0].liveQuote.routeLabels.join(" → ") || "Solana AMMs"}${rebalanceOrders[0].liveQuote.trancheCount > 1 ? `, ${rebalanceOrders[0].liveQuote.trancheCount} TWAP tranches` : ""})`
        : `Evaluated ${policyChecks.length} rules (${breachCount} breaches) → Drafted ${rebalanceOrders.length} executable rebalance order(s)`,
    rawPreview: liveQuoteEvidence
      ? { jupiterLiveQuote: liveQuoteEvidence, squadsProposalJson }
      : squadsProposalJson,
  });
  trace.push({
    step: 4,
    title: liveQuoteEvidence
      ? "Fetch Live Jupiter Route Quote & Draft Squads v4 Proposal"
      : "Evaluate Risk Policy & Draft Squads v4 Proposal",
    tool: liveQuoteEvidence ? "GET lite-api.jup.ag/swap/v1/quote" : "Treasury Policy Engine",
    transport: "Jupiter Quote",
    status: "verified",
    durationMs: liveQuoteDurationMs,
    detail:
      rebalanceOrders[0]?.liveQuote
        ? `${rebalanceOrders[0].liveQuote.routeLabels.slice(0, 2).join(" + ") || "Jupiter"} • ${rebalanceOrders[0].liveQuote.priceImpactPct}% impact • ${rebalanceOrders[0].liveQuote.trancheCount} tranche(s)`
        : `${overallStatus} • ${breachCount} policy breach(es) • ${rebalanceOrders.length} swap proposal(s)`,
    evidenceId: "E4",
  });

  const deterministicFallback = `${overallStatus}: Vault ${cleanWallet.slice(0, 6)}… holds ${formatUsd(totalValueUsd)} across ${holdings.length} valued Solana assets [#E1]. Stablecoin runway is ${stablecoinPct.toFixed(1)}% (policy ≥${policy.minStablecoinPct}%) and top volatile holding is ${topAssetSymbol} at ${topAssetPct.toFixed(1)}% (cap ≤${policy.maxSingleAssetPct}%) [#E2][#E3]. ${rebalanceOrders.length > 0 ? `Drafted Squads v4 swap of ${rebalanceOrders[0].amountUi} ${rebalanceOrders[0].fromSymbol} → USDC (${formatUsd(rebalanceOrders[0].estimatedUsd)}) [#E4].` : "Treasury is currently within policy bounds [#E4]."}`;

  const synth = await synthesizeGroundedSummary({
    agentRole: "Squads Solana Treasury Policy Agent (TREASURY-03)",
    deterministicFallback,
    evidence,
  });

  return {
    agentId: "TREASURY-03",
    generatedAt: new Date().toISOString(),
    synthesisEngine: synth.engine,
    mcpServerVersion: mcpVersion,
    walletAddress: cleanWallet,
    policy,
    totalValueUsd: Math.round(totalValueUsd * 100) / 100,
    solBalance: onchain.solBalance,
    stablecoinPct,
    topAssetSymbol,
    topAssetPct,
    overallStatus,
    executiveSummary: synth.text,
    holdings,
    policyChecks,
    rebalanceOrders,
    squadsProposalJson,
    trace,
    evidence,
  };
}
