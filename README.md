# GeckoSentry — Zero-Hallucination Solana AI Agents (CoinGecko MCP)

**Built for [Long Tail: AI Agents with CoinGecko Data](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data) on Superteam Earn.**

- **Live Agent Mission Control:** https://geckosentry.vercel.app/
- **Reusable Agent Skill:** [`skills/geckosentry-solana/SKILL.md`](skills/geckosentry-solana/SKILL.md)
- **Data Attribution:** Powered by [CoinGecko API](https://www.coingecko.com/en/api) & CoinGecko Official MCP Server (`https://mcp.api.coingecko.com/mcp`) + Solana Mainnet RPC + Jupiter Quote API
- **Security:** Full 6-phase Cloudflare `security-audit` remediated (anti-hallucination Base58 prompt guard, bounded 8 KB JSON bodies, server-only API keys, CSP & HSTS headers)

GeckoSentry is an autonomous Solana agent workbench wired directly to **CoinGecko's official MCP Server** (`https://mcp.api.coingecko.com/mcp` / `https://mcp.pro-api.coingecko.com/mcp`), CoinGecko On-Chain Solana APIs, and **Solana Mainnet RPC**. Every single number emitted by every agent carries a **clickable Evidence Proof Chip (`#E1`–`#E5`)** that opens the exact raw upstream JSON payload and UTC timestamp — guaranteeing **0% hallucinated figures**.

---

## Three Autonomous Solana Agents in One Mission Control

1. **`DD-01` — Token Due-Diligence Agent (`/api/agent/dd`)**
   - Ingests any Solana ticker (`BONK`, `JUP`, `WIF`), SPL mint address, or pool address.
   - Runs a 5-step verified tool pipeline: CoinGecko MCP SOL macro benchmark → On-Chain Pool Liquidity/Volume → 48h Hourly OHLCV volatility → 300-trade wallet-concentration wash audit → **Solana Mainnet RPC `getAccountInfo(jsonParsed)`** verification of `mintAuthority` and `freezeAuthority`.
   - Outputs a scored verdict (`APPROVE / CAUTION / REJECT`), clickable evidence drawer, and 1-click downloadable Markdown DD Memo.

2. **`MOVE-02` — "Why Did It Move?" Forensic Agent (`/api/agent/why-moved`)**
   - Automatically detects top-moving trending Solana pools (or inspects any user-specified token).
   - Correlates 1h/6h/24h price and volume acceleration with whale buy/sell clusters (including clickable **Solscan transaction proofs**) and live Solana sector rotation via **CoinGecko MCP `execute`**.

3. **`TREASURY-03` — Squads / Solana Treasury Policy Agent (`/api/agent/treasury`)**
   - Paste **any real Solana wallet or Squads Multisig vault** (or connect Phantom/Solflare in 1 click).
   - Reads live SOL + SPL balances directly from **Solana Mainnet RPC** (`getBalance` + `getTokenAccountsByOwner`), prices every holding live via **CoinGecko MCP** and `/onchain/simple/networks/solana/token_price/{mints}`.
   - Evaluates configurable risk policies (`Min Stablecoin Runway %`, `Max Single-Asset Cap %`), fetches **live Jupiter Quote API routing (`lite-api.jup.ag/swap/v1/quote`)** with institutional TWAP tranche sizing, supports **cryptographic Phantom/Solflare Signer Attestation**, and exports a ready **Squads v4 Multisig Proposal JSON**.
4. **Autonomous Natural-Language Command Router (`/api/agent/ask`)**
   - Ask plain-English Solana questions (*"Is BONK safe?"*, *"Why did the top Solana token spike?"*, *"Audit Jupiter's vault against 35% stablecoin policy"*) — automatically dispatches the right CoinGecko MCP + Solana RPC + Jupiter agent pipeline.

---

## CoinGecko MCP Server & Reusable Agent Skill

- **Live JSON-RPC 2.0 Streamable HTTP MCP Client (`src/lib/mcp-client.ts`):** Establishes a real `mcp-session-id` session with `https://mcp.api.coingecko.com/mcp` (or `https://mcp.pro-api.coingecko.com/mcp` when `COINGECKO_API_TIER=pro`) and invokes CoinGecko's live `execute` tool.
- **Included Agent Skill (`skills/geckosentry-solana/SKILL.md`):** Portable agent playbook documenting the exact zero-hallucination grounding workflow for Claude Code, Cursor, and Antigravity agents.
- **Optional Gemini Grounded Synthesis (`src/lib/llm.ts`):** Drop a `GEMINI_API_KEY` into `.env.local` for live Gemini narrative synthesis strictly constrained to verified evidence JSON — or run out-of-the-box with the deterministic zero-hallucination engine.

---

## Local Setup

```bash
npm install
cp .env.example .env.local
# Add COINGECKO_API_KEY in .env.local (never commit .env.local!)
npm run dev
```

*Data powered by [CoinGecko API](https://www.coingecko.com/en/api) & CoinGecko Official MCP Server.*
