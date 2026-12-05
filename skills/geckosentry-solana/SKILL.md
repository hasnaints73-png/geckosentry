---
name: geckosentry-solana-agent
description: Grounded Solana due-diligence, move-attribution, and Squads treasury policy playbook powered by CoinGecko MCP Server, CoinGecko On-Chain API, and Solana Mainnet RPC.
---

# GeckoSentry Solana Agent Skill

Use this skill whenever performing autonomous token due diligence, sudden-move attribution, or Solana/Squads treasury risk enforcement.

## Core Grounding Rules
1. **Zero Hallucinations:** Never invent a price, reserve, volume, holder percentage, or authority status. Every numeric claim must cite its live evidence ID (`[#E1]`, `[#E2]`, …).
2. **MCP First, Authenticated REST Fallback:** Connect to `https://mcp.pro-api.coingecko.com/mcp` (Analyst/Pro) or `https://mcp.api.coingecko.com/mcp` (Demo) via JSON-RPC 2.0 Streamable HTTP (`tools/call` → `execute`), falling back to authenticated CoinGecko REST API on rate limits.
3. **Always Verify Solana On-Chain Truth:** Cross-check CoinGecko pool/token telemetry against live Solana Mainnet RPC (`getAccountInfo(jsonParsed)` for mint/freeze authority; `getBalance` + `getTokenAccountsByOwner` for real vault holdings).

## Standard Operating Workflows

### 1. Token Due-Diligence (`DD-01`)
- Resolve ticker, mint, or pool address via `/onchain/search/pools?network=solana`.
- Pull pool liquidity, FDV, age, 24h transactions, 48h hourly OHLCV, and 300 recent trades.
- Compute wallet dispersion & Top-3 wallet share to flag wash trading.
- Verify `mintAuthority` and `freezeAuthority` directly on Solana Mainnet RPC.
- Emit a structured verdict (`APPROVE` / `CAUTION` / `REJECT`) with clickable raw-JSON citations.

### 2. "Why Did It Move?" (`MOVE-02`)
- Pull 1h / 6h / 24h price & volume deltas plus recent on-chain trades.
- Identify whale buy/sell clusters (`tx_hash` links to Solscan) and anomalous trades.
- Cross-check Solana sector momentum via `/coins/categories` (or CoinGecko MCP `execute`).

### 3. Squads / Solana Treasury Policy Guard (`TREASURY-03`)
- Read live SOL and SPL balances directly from Solana Mainnet RPC.
- Price SOL via CoinGecko MCP `execute` and SPL mints via `/onchain/simple/networks/solana/token_price/{mints}`.
- Evaluate policy thresholds (`minStablecoinPct`, `maxSingleAssetPct`, `minPoolLiquidityUsd`).
- Draft deterministic rebalance swap orders + exportable Squads v4 Multisig proposal JSON + Jupiter Swap URLs.
