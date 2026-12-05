"use client";

import { useState } from "react";
import {
  Bot,
  ShieldCheck,
  ShieldAlert,
  Zap,
  Landmark,
  Search,
  Loader2,
  ExternalLink,
  Download,
  Copy,
  Check,
  Wallet,
  Sparkles,
  FileSearch,
  AlertTriangle,
  CheckCircle2,
  ArrowRightLeft,
} from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from "recharts";
import {
  DiscoveryPreset,
  DueDiligenceReport,
  EvidenceItem,
  TreasuryPolicyReport,
  WhyMovedReport,
} from "@/lib/types";
import { formatAge, formatPct, formatUsd, shortAddress } from "@/lib/format";
import { TraceTimeline } from "./TraceTimeline";
import { EvidenceDrawer } from "./EvidenceDrawer";

type AgentTab = "dd" | "move" | "treasury";

const TREASURY_PRESETS = [
  {
    label: "Solana Ecosystem Mega-Vault",
    address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
    desc: "Institutional SOL + SPL treasury",
  },
  {
    label: "Jupiter Protocol Vault",
    address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    desc: "Active Solana DeFi vault (SOL + 30 SPLs)",
  },
  {
    label: "Solana Labs Public Wallet",
    address: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
    desc: "Multi-SPL Solana wallet",
  },
];

interface SolanaWalletProvider {
  connect: () => Promise<{ publicKey: { toString(): string } }>;
  signMessage?: (msg: Uint8Array, encoding?: string) => Promise<{ signature: Uint8Array }>;
}

declare global {
  interface Window {
    solana?: SolanaWalletProvider;
    solflare?: SolanaWalletProvider;
  }
}

export function GeckoSentryApp({
  initialPresets,
  initialDdReport,
}: {
  initialPresets: DiscoveryPreset[];
  initialDdReport: DueDiligenceReport | null;
}) {
  const [activeAgent, setActiveAgent] = useState<AgentTab>("dd");
  const [inspectEvidence, setInspectEvidence] = useState<EvidenceItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Natural-language Autonomous Orchestrator state
  const [askPrompt, setAskPrompt] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [askRationale, setAskRationale] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);

  // Phantom cryptographic attestation bound via SHA-256 to full canonical Squads v4 proposal
  const [signedAttestation, setSignedAttestation] = useState<{
    signer: string;
    proposalSha256: string;
    signedPayload: string;
    signatureHex: string;
    signedAt: string;
  } | null>(null);

  // Agent 1: Due Diligence state
  const [ddQuery, setDdQuery] = useState(initialDdReport?.target.poolAddress || "BONK");
  const [ddReport, setDdReport] = useState<DueDiligenceReport | null>(initialDdReport);
  const [ddLoading, setDdLoading] = useState(false);
  const [ddError, setDdError] = useState<string | null>(null);

  // Agent 2: Why Did It Move state
  const [moveQuery, setMoveQuery] = useState("");
  const [moveReport, setMoveReport] = useState<WhyMovedReport | null>(null);
  const [moveLoading, setMoveLoading] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  // Agent 3: Treasury Policy state
  const [treasuryWallet, setTreasuryWallet] = useState(TREASURY_PRESETS[0].address);
  const [minStablePct, setMinStablePct] = useState(30);
  const [maxAssetPct, setMaxAssetPct] = useState(40);
  const [treasuryReport, setTreasuryReport] = useState<TreasuryPolicyReport | null>(null);
  const [treasuryLoading, setTreasuryLoading] = useState(false);
  const [treasuryError, setTreasuryError] = useState<string | null>(null);

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function runNaturalAsk(overridePrompt?: string) {
    const p = (overridePrompt ?? askPrompt).trim();
    if (!p) return;
    if (overridePrompt) setAskPrompt(overridePrompt);
    setAskLoading(true);
    setAskError(null);
    setAskRationale(null);
    try {
      const res = await fetch("/api/agent/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: p }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Autonomous agent execution failed");
      setAskRationale(json.rationale || null);
      if (json.routedAgent === "dd") {
        setActiveAgent("dd");
        setDdReport(json.report as DueDiligenceReport);
        setDdQuery((json.report as DueDiligenceReport).target.poolName);
      } else if (json.routedAgent === "move") {
        setActiveAgent("move");
        setMoveReport(json.report as WhyMovedReport);
      } else if (json.routedAgent === "treasury") {
        setActiveAgent("treasury");
        setTreasuryReport(json.report as TreasuryPolicyReport);
        setTreasuryWallet((json.report as TreasuryPolicyReport).walletAddress);
        setSignedAttestation(null);
      }
    } catch (e) {
      setAskError(e instanceof Error ? e.message : "Agent router failed");
    } finally {
      setAskLoading(false);
    }
  }

  async function signSquadsAttestation() {
    if (!treasuryReport) return;
    const provider = window.solana || window.solflare;
    if (!provider || !provider.signMessage) {
      setTreasuryError("Install Phantom or Solflare to cryptographically sign the Squads v4 proposal.");
      return;
    }
    try {
      const conn = await provider.connect();
      const signer = conn.publicKey.toString();
      const signedAt = new Date().toISOString();

      // Canonical deterministic JSON serialization so SHA-256 cryptographically binds policyEvaluated + proposedInstructions
      const canonicalize = (val: unknown): unknown => {
        if (Array.isArray(val)) return val.map(canonicalize);
        if (val && typeof val === "object") {
          return Object.keys(val as Record<string, unknown>)
            .sort()
            .reduce<Record<string, unknown>>((acc, k) => {
              acc[k] = canonicalize((val as Record<string, unknown>)[k]);
              return acc;
            }, {});
        }
        return val;
      };
      const canonicalStr = JSON.stringify(canonicalize(treasuryReport.squadsProposalJson));
      const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalStr));
      const proposalSha256 = Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      const firstOrder = treasuryReport.rebalanceOrders[0];
      const orderSummary = firstOrder
        ? `SWAP ${firstOrder.amountUi} ${firstOrder.fromSymbol} -> ${firstOrder.toSymbol} (${firstOrder.toMint})`
        : "NO_SWAP_INSTRUCTIONS";
      const nonce = crypto.randomUUID();
      const signedPayload = [
        "GeckoSentry Squads v4 Proposal Attestation",
        `Domain: ${window.location.origin}`,
        `Vault: ${treasuryReport.walletAddress}`,
        `NAV USD: ${treasuryReport.totalValueUsd}`,
        `Status: ${treasuryReport.overallStatus}`,
        `Instructions (${treasuryReport.rebalanceOrders.length}): ${orderSummary}`,
        `Proposal SHA-256: ${proposalSha256}`,
        `Nonce: ${nonce}`,
        `Timestamp: ${signedAt}`,
      ].join("\n");

      const { signature } = await provider.signMessage(
        new TextEncoder().encode(signedPayload),
        "utf8"
      );
      const signatureHex = Array.from(signature)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      setSignedAttestation({ signer, proposalSha256, signedPayload, signatureHex, signedAt });
    } catch {
      setTreasuryError("Proposal signature cancelled in wallet.");
    }
  }

  async function runDd(overrideQuery?: string) {
    const q = (overrideQuery ?? ddQuery).trim();
    if (!q) return;
    if (overrideQuery) setDdQuery(overrideQuery);
    setDdLoading(true);
    setDdError(null);
    try {
      const res = await fetch("/api/agent/dd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Due-Diligence run failed");
      setDdReport(json as DueDiligenceReport);
    } catch (e) {
      setDdError(e instanceof Error ? e.message : "Agent error");
    } finally {
      setDdLoading(false);
    }
  }

  async function runWhyMoved(overrideQuery?: string) {
    const q = (overrideQuery ?? moveQuery).trim();
    if (overrideQuery !== undefined) setMoveQuery(overrideQuery);
    setMoveLoading(true);
    setMoveError(null);
    try {
      const res = await fetch("/api/agent/why-moved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Move-Attribution run failed");
      setMoveReport(json as WhyMovedReport);
    } catch (e) {
      setMoveError(e instanceof Error ? e.message : "Agent error");
    } finally {
      setMoveLoading(false);
    }
  }

  async function runTreasury(overrideWallet?: string) {
    const w = (overrideWallet ?? treasuryWallet).trim();
    if (!w) return;
    if (overrideWallet) setTreasuryWallet(overrideWallet);
    setTreasuryLoading(true);
    setTreasuryError(null);
    try {
      const res = await fetch("/api/agent/treasury", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: w,
          minStablecoinPct: minStablePct,
          maxSingleAssetPct: maxAssetPct,
          minPoolLiquidityUsd: 25_000,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Treasury Policy run failed");
      setTreasuryReport(json as TreasuryPolicyReport);
      setSignedAttestation(null);
    } catch (e) {
      setTreasuryError(e instanceof Error ? e.message : "Agent error");
    } finally {
      setTreasuryLoading(false);
    }
  }

  async function connectMySolanaWallet() {
    const provider = window.solana || window.solflare;
    if (!provider) {
      setTreasuryError("Install Phantom or Solflare extension to audit your own wallet, or pick a live vault preset.");
      return;
    }
    try {
      const resp = await provider.connect();
      const addr = resp.publicKey.toString();
      setTreasuryWallet(addr);
      runTreasury(addr);
    } catch {
      setTreasuryError("Wallet connection cancelled.");
    }
  }

  function downloadJson(filename: string, obj: unknown) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadDdMarkdown(r: DueDiligenceReport) {
    const md = `# GeckoSentry Due-Diligence Memo: ${r.target.poolName}

- **Verdict:** ${r.verdict} (${r.riskScore}/100)
- **DEX:** ${r.target.dexName} | **Price:** ${formatUsd(r.target.priceUsd, false)} (${formatPct(r.target.priceChange24h)} 24h)
- **Liquidity:** ${formatUsd(r.target.reserveUsd)} | **24h Volume:** ${formatUsd(r.target.volume24hUsd)}
- **Solana RPC Audit:** Mint ${r.solanaAudit.mintRevoked ? "REVOKED" : "ACTIVE"} | Freeze ${r.solanaAudit.freezeRevoked ? "REVOKED" : "ACTIVE"}
- **Generated:** ${r.generatedAt} (${r.synthesisEngine})

## Executive Summary
${r.executiveSummary}

## Grounded Findings
${r.claims.map((c) => `- **${c.heading}** [${c.evidenceIds.join(", ")}]: ${c.text}`).join("\n")}

## Verified Evidence Sources
${r.evidence.map((e) => `- **#${e.id}** (${e.transport} · ${e.endpoint}): ${e.summary}`).join("\n")}

*Powered by CoinGecko MCP Server, CoinGecko API & Solana Mainnet RPC.*
`;
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `geckosentry-dd-${r.target.baseSymbol.toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeMcpVersion =
    ddReport?.mcpServerVersion ||
    moveReport?.mcpServerVersion ||
    treasuryReport?.mcpServerVersion ||
    "coingecko_mcp (live)";

  return (
    <div className="min-h-screen flex flex-col bg-[#070a0e] text-[#e5ecf4]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#070a0e]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/15 text-cyan-300">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">GeckoSentry</h1>
                <span className="rounded-full border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-purple-300">
                  MCP + SOLANA AGENTS
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Zero-Hallucination Autonomous Agents — Every Number Clickable to Raw CoinGecko & RPC JSON
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 px-2.5 py-1.5 font-mono text-[11px] text-purple-200">
              <Sparkles className="h-3.5 w-3.5 text-purple-400" />
              <span>MCP: {activeMcpVersion}</span>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-lime-500/30 bg-lime-500/10 px-2.5 py-1.5 font-mono text-[11px] text-lime-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>0% Hallucination Mode</span>
            </div>
          </div>
        </div>

        {/* 3 Agent Mode Selector */}
        <div className="mx-auto max-w-7xl px-4 pb-3 sm:px-6">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              {
                id: "dd" as const,
                code: "DD-01",
                title: "Token Due-Diligence Agent",
                sub: "Pool liquidity + wash forensics + Solana RPC mint audit",
                icon: ShieldCheck,
              },
              {
                id: "move" as const,
                code: "MOVE-02",
                title: '"Why Did It Move?" Agent',
                sub: "Whale tx attribution + Solscan proofs + sector context",
                icon: Zap,
              },
              {
                id: "treasury" as const,
                code: "TREASURY-03",
                title: "Squads Treasury Policy Agent",
                sub: "Live SPL vault scan + policy guard + Squads v4 proposal",
                icon: Landmark,
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeAgent === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveAgent(item.id);
                    if (item.id === "move" && !moveReport && !moveLoading) {
                      runWhyMoved("");
                    }
                    if (item.id === "treasury" && !treasuryReport && !treasuryLoading) {
                      runTreasury(treasuryWallet);
                    }
                  }}
                  className={`rounded-xl border p-3 text-left transition flex items-start gap-3 ${
                    active
                      ? "border-cyan-500/70 bg-cyan-500/10 shadow-lg shadow-cyan-950/30"
                      : "border-slate-800/90 bg-[#0b1018] hover:border-slate-700"
                  }`}
                >
                  <div
                    className={`mt-0.5 rounded-lg p-2 ${
                      active ? "bg-cyan-500/20 text-cyan-300" : "bg-slate-800/80 text-slate-400"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-bold text-cyan-400">
                        {item.code}
                      </span>
                      <span className="text-xs font-bold text-white truncate">{item.title}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-1">{item.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        {/* AUTONOMOUS NATURAL-LANGUAGE COMMAND BAR */}
        <section className="rounded-xl border border-purple-500/30 bg-gradient-to-r from-[#0e101c] via-[#0b111c] to-[#0a131a] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-purple-300">
              <Sparkles className="h-3.5 w-3.5 text-purple-400" />
              Autonomous Natural-Language Agent Router (CoinGecko MCP + Solana RPC + Jupiter)
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              Auto-routes to DD-01, MOVE-02, or TREASURY-03
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runNaturalAsk();
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={askPrompt}
              onChange={(e) => setAskPrompt(e.target.value)}
              placeholder='Ask anything: e.g. "Is BONK safe?", "Why did the top Solana token move?", or "Audit Jupiter vault against 35% stablecoin policy"'
              className="flex-1 min-w-[260px] rounded-lg border border-purple-500/30 bg-[#06090f] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={askLoading}
              className="flex items-center gap-2 rounded-lg bg-purple-500 px-4 py-2.5 text-xs font-bold text-white hover:bg-purple-400 transition disabled:opacity-50"
            >
              {askLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {askLoading ? "Dispatching Agent…" : "Ask GeckoSentry"}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-slate-500">Try:</span>
            {[
              "Run full due diligence on BONK and verify Solana mint authority",
              "Why did the top moving Solana token spike today?",
              "Audit Solana Mega-Vault against 30% stablecoin runway policy",
            ].map((sample) => (
              <button
                key={sample}
                onClick={() => runNaturalAsk(sample)}
                disabled={askLoading}
                className="rounded-md border border-slate-800 bg-[#070b11] px-2.5 py-1 text-slate-300 hover:border-purple-500/50 hover:text-purple-200 transition"
              >
                “{sample}”
              </button>
            ))}
          </div>

          {askRationale && (
            <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 font-mono text-[11px] text-cyan-200">
              ✓ Autonomous Dispatch: {askRationale}
            </div>
          )}
          {askError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {askError}
            </div>
          )}
        </section>

        {/* ================================================================ */}
        {/* AGENT 1: TOKEN DUE-DILIGENCE AGENT (DD-01) */}
        {/* ================================================================ */}
        {activeAgent === "dd" && (
          <div className="space-y-5">
            {/* Command Bar */}
            <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-4 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runDd();
                }}
                className="flex flex-wrap gap-2"
              >
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    value={ddQuery}
                    onChange={(e) => setDdQuery(e.target.value)}
                    placeholder="Enter Solana ticker (BONK, JUP, WIF), token mint, or pool address…"
                    className="w-full rounded-lg border border-slate-700 bg-[#06090d] pl-9 pr-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={ddLoading}
                  className="flex items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300 transition disabled:opacity-50"
                >
                  {ddLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Bot className="h-4 w-4" />
                  )}
                  {ddLoading ? "Executing MCP + RPC Tools…" : "Run Due-Diligence Agent"}
                </button>
              </form>

              {/* Live Trending Solana Presets */}
              {initialPresets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-mono text-slate-500 mr-1">Live Trending Solana Pools:</span>
                  {initialPresets.slice(0, 6).map((p) => (
                    <button
                      key={p.poolAddress}
                      onClick={() => runDd(p.poolAddress)}
                      className="rounded-md border border-slate-800 bg-[#070b11] px-2 py-1 font-mono text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 transition"
                    >
                      {p.baseSymbol}{" "}
                      <span className={p.change24h >= 0 ? "text-emerald-400" : "text-rose-400"}>
                        {formatPct(p.change24h)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {ddError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
                {ddError}
              </div>
            )}

            {ddLoading && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-10 text-center">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-cyan-400" />
                <p className="mt-3 font-mono text-xs text-cyan-200">
                  Running 5 live tool calls: CoinGecko MCP → On-Chain Pool → 48h OHLCV → 300-Trade Forensics → Solana Mainnet RPC…
                </p>
              </div>
            )}

            {ddReport && !ddLoading && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Left 7 cols: Verdict + Sourced Memo */}
                <div className="lg:col-span-7 space-y-5">
                  {/* Verdict Header Card */}
                  <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                              ddReport.verdict.startsWith("APPROVE")
                                ? "bg-emerald-500/20 text-emerald-300"
                                : ddReport.verdict.startsWith("CAUTION")
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {ddReport.verdict}
                          </span>
                          <span className="font-mono text-xs text-slate-400">
                            Safety Score: <strong className="text-white">{ddReport.riskScore}/100</strong>
                          </span>
                        </div>
                        <h2 className="mt-2 text-xl font-bold text-white">
                          {ddReport.target.poolName}{" "}
                          <span className="text-sm font-normal text-slate-400">
                            ({ddReport.target.dexName})
                          </span>
                        </h2>
                        <div className="mt-1 flex flex-wrap gap-3 font-mono text-xs text-slate-400">
                          <span>Price {formatUsd(ddReport.target.priceUsd, false)}</span>
                          <span>Liq {formatUsd(ddReport.target.reserveUsd)}</span>
                          <span>24h Vol {formatUsd(ddReport.target.volume24hUsd)}</span>
                          <span>Age {formatAge(ddReport.target.ageHours)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => downloadDdMarkdown(ddReport)}
                          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#070b11] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/50"
                        >
                          <Download className="h-3.5 w-3.5" /> Export Memo .md
                        </button>
                        <a
                          href={`https://jup.ag/swap/SOL-${ddReport.target.baseAddress}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 rounded-lg bg-lime-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-lime-300"
                        >
                          Jupiter <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>

                    {/* Executive Summary */}
                    <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-4 text-xs leading-relaxed text-slate-100">
                      <div className="mb-1 flex items-center justify-between font-mono text-[10px] uppercase text-cyan-400">
                        <span>Grounded Executive Brief</span>
                        <span>{ddReport.synthesisEngine}</span>
                      </div>
                      {ddReport.executiveSummary}
                    </div>

                    {/* Grounded Claims with Clickable Citation Chips */}
                    <div className="space-y-2.5">
                      {ddReport.claims.map((claim, i) => (
                        <div
                          key={i}
                          className="rounded-xl border border-slate-800/80 bg-[#070b11] p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {claim.severity === "positive" ? (
                                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                              ) : claim.severity === "critical" ? (
                                <ShieldAlert className="h-4 w-4 text-rose-400" />
                              ) : claim.severity === "warning" ? (
                                <AlertTriangle className="h-4 w-4 text-amber-400" />
                              ) : (
                                <FileSearch className="h-4 w-4 text-cyan-400" />
                              )}
                              <span className="text-xs font-bold text-slate-100">
                                {claim.heading}
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              {claim.evidenceIds.map((eid) => {
                                const ev = ddReport.evidence.find((e) => e.id === eid);
                                return (
                                  <button
                                    key={eid}
                                    onClick={() => ev && setInspectEvidence(ev)}
                                    className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/30 transition"
                                  >
                                    Verify #{eid}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                            {claim.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 48h OHLCV Curve */}
                  {ddReport.candles.length > 1 && (
                    <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-4">
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="font-mono uppercase text-slate-400">
                          48h CoinGecko OHLCV Price Verification
                        </span>
                        <span className="font-mono text-cyan-400">
                          {ddReport.candles.length} candles
                        </span>
                      </div>
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={ddReport.candles}>
                            <defs>
                              <linearGradient id="ddGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <XAxis dataKey="label" stroke="#475569" fontSize={10} tickLine={false} />
                            <YAxis
                              stroke="#475569"
                              fontSize={10}
                              domain={["auto", "auto"]}
                              tickFormatter={(v) => formatUsd(Number(v), false)}
                              width={68}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "#0a0f16",
                                borderColor: "#1e293b",
                                borderRadius: "8px",
                                fontSize: "11px",
                              }}
                              formatter={(v) => [formatUsd(Number(v ?? 0), false), "Close"]}
                            />
                            <Area
                              type="monotone"
                              dataKey="close"
                              stroke="#06b6d4"
                              strokeWidth={2}
                              fill="url(#ddGrad)"
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right 5 cols: Live Tool Trace + Solana Security Summary */}
                <div className="lg:col-span-5 space-y-5">
                  <TraceTimeline
                    trace={ddReport.trace}
                    evidence={ddReport.evidence}
                    onInspectEvidence={setInspectEvidence}
                  />

                  <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Solana Mainnet RPC & Trade Forensics
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                      <div className="rounded-lg bg-[#070b11] p-3">
                        <div className="text-[10px] text-slate-500">MINT AUTHORITY</div>
                        <div
                          className={`mt-1 font-bold ${
                            ddReport.solanaAudit.mintRevoked ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {ddReport.solanaAudit.mintRevoked ? "REVOKED ✓" : "ACTIVE ⚠️"}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#070b11] p-3">
                        <div className="text-[10px] text-slate-500">FREEZE AUTHORITY</div>
                        <div
                          className={`mt-1 font-bold ${
                            ddReport.solanaAudit.freezeRevoked ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {ddReport.solanaAudit.freezeRevoked ? "REVOKED ✓" : "ACTIVE ⚠️"}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#070b11] p-3">
                        <div className="text-[10px] text-slate-500">TOP-3 WALLET SHARE</div>
                        <div className="mt-1 font-bold text-slate-100">
                          {ddReport.tradeForensics.top3WalletSharePct}%
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#070b11] p-3">
                        <div className="text-[10px] text-slate-500">ORGANIC SCORE</div>
                        <div className="mt-1 font-bold text-cyan-300">
                          {ddReport.tradeForensics.organicScore} / 100
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* AGENT 2: "WHY DID IT MOVE?" FORENSIC AGENT (MOVE-02) */}
        {/* ================================================================ */}
        {activeAgent === "move" && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-4 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runWhyMoved();
                }}
                className="flex flex-wrap gap-2"
              >
                <input
                  type="text"
                  value={moveQuery}
                  onChange={(e) => setMoveQuery(e.target.value)}
                  placeholder="Leave empty to auto-investigate top moving Solana token, or enter ticker/pool…"
                  className="flex-1 min-w-[240px] rounded-lg border border-slate-700 bg-[#06090d] px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={moveLoading}
                  className="flex items-center gap-2 rounded-lg bg-lime-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-lime-300 transition disabled:opacity-50"
                >
                  {moveLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Zap className="h-4 w-4" />
                  )}
                  {moveLoading ? "Investigating Order Flow…" : 'Investigate "Why Did It Move?"'}
                </button>
              </form>
            </div>

            {moveError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
                {moveError}
              </div>
            )}

            {moveLoading && (
              <div className="rounded-xl border border-lime-500/30 bg-lime-500/5 p-10 text-center">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-lime-400" />
                <p className="mt-3 font-mono text-xs text-lime-200">
                  Scanning Solana trending movers, extracting whale Solscan transactions, and querying CoinGecko MCP sector data…
                </p>
              </div>
            )}

            {moveReport && !moveLoading && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="lg:col-span-7 space-y-5">
                  <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                            moveReport.moveDirection === "SURGING"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : moveReport.moveDirection === "DUMPING"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {moveReport.moveDirection}
                        </span>
                        <h2 className="mt-2 text-xl font-bold text-white">
                          {moveReport.target.poolName}{" "}
                          <span className="font-mono text-base text-slate-400">
                            ({formatPct(moveReport.target.change24h)} 24h)
                          </span>
                        </h2>
                        <p className="mt-1 text-xs font-medium text-lime-300">
                          Catalyst: {moveReport.primaryCatalyst}
                        </p>
                      </div>
                      <div className="flex flex-col items-end font-mono text-xs tabular-nums shrink-0">
                        <div className="text-lg font-bold text-white">
                          {formatUsd(moveReport.target.priceUsd, false)}
                        </div>
                        <div className="text-slate-400">
                          1h {formatPct(moveReport.target.change1h)} · 6h{" "}
                          {formatPct(moveReport.target.change6h)}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-lime-500/25 bg-lime-500/5 p-4 text-xs leading-relaxed text-slate-100">
                      {moveReport.executiveBrief}
                    </div>

                    {/* Grounded Claims */}
                    <div className="space-y-2.5">
                      {moveReport.claims.map((c, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-800/80 bg-[#070b11] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-100">{c.heading}</span>
                            <div className="flex gap-1">
                              {c.evidenceIds.map((eid) => {
                                const ev = moveReport.evidence.find((e) => e.id === eid);
                                return (
                                  <button
                                    key={eid}
                                    onClick={() => ev && setInspectEvidence(ev)}
                                    className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/30"
                                  >
                                    Verify #{eid}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <p className="mt-1 text-xs text-slate-300">{c.text}</p>
                        </div>
                      ))}
                    </div>

                    {/* Whale Tx Proofs */}
                    <div>
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                        Whale On-Chain Transaction Proofs (Solscan Verified)
                      </h3>
                      <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-[#070b11] font-mono text-xs">
                        {moveReport.whaleTrades.map((w, i) => (
                          <div
                            key={`${w.txHash}-${i}`}
                            className="flex items-center justify-between px-3.5 py-2.5"
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`w-11 rounded px-1.5 py-0.5 text-center text-[10px] font-bold uppercase ${
                                  w.kind === "buy"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-rose-500/20 text-rose-300"
                                }`}
                              >
                                {w.kind}
                              </span>
                              <span className="font-bold text-white tabular-nums">
                                {formatUsd(w.volumeUsd)}
                              </span>
                              <span className="text-slate-500">{shortAddress(w.wallet)}</span>
                            </div>
                            {w.txHash && (
                              <a
                                href={`https://solscan.io/tx/${w.txHash}`}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center gap-1 text-cyan-400 hover:underline"
                              >
                                Solscan <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 space-y-5">
                  <TraceTimeline
                    trace={moveReport.trace}
                    evidence={moveReport.evidence}
                    onInspectEvidence={setInspectEvidence}
                  />

                  {/* Sector Benchmarks */}
                  <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-4 space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Solana Sector Backdrop (CoinGecko MCP)
                    </h3>
                    {moveReport.sectorContext.map((s) => (
                      <div
                        key={s.name}
                        className="flex items-center justify-between rounded-lg bg-[#070b11] px-3 py-2 text-xs font-mono"
                      >
                        <span className="text-slate-300">{s.name}</span>
                        <span
                          className={
                            s.change24h >= 0 ? "text-emerald-400 font-bold" : "text-rose-400 font-bold"
                          }
                        >
                          {formatPct(s.change24h)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* AGENT 3: SQUADS / SOLANA TREASURY POLICY AGENT (TREASURY-03) */}
        {/* ================================================================ */}
        {activeAgent === "treasury" && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-mono text-slate-500">Public Vault Presets:</span>
                  {TREASURY_PRESETS.map((p) => (
                    <button
                      key={p.address}
                      onClick={() => runTreasury(p.address)}
                      className={`rounded-md border px-2.5 py-1 font-mono transition ${
                        treasuryWallet === p.address
                          ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-200"
                          : "border-slate-800 bg-[#070b11] text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={connectMySolanaWallet}
                  className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Wallet className="h-3.5 w-3.5" /> Audit My Phantom / Solflare
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runTreasury();
                }}
                className="grid grid-cols-1 gap-3 md:grid-cols-12"
              >
                <div className="md:col-span-6">
                  <label className="block font-mono text-[10px] uppercase text-slate-500 mb-1">
                    Solana Wallet or Squads Multisig Vault Address
                  </label>
                  <input
                    type="text"
                    value={treasuryWallet}
                    onChange={(e) => setTreasuryWallet(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#06090d] px-3 py-2 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-mono text-[10px] uppercase text-slate-500 mb-1">
                    Min Stablecoin %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={95}
                    value={minStablePct}
                    onChange={(e) => setMinStablePct(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-[#06090d] px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-mono text-[10px] uppercase text-slate-500 mb-1">
                    Max Asset Cap %
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={maxAssetPct}
                    onChange={(e) => setMaxAssetPct(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-[#06090d] px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div className="md:col-span-2 flex items-end">
                  <button
                    type="submit"
                    disabled={treasuryLoading}
                    className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                  >
                    {treasuryLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Landmark className="h-4 w-4" />
                    )}
                    Evaluate
                  </button>
                </div>
              </form>
            </div>

            {treasuryError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
                {treasuryError}
              </div>
            )}

            {treasuryLoading && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-10 text-center">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-cyan-400" />
                <p className="mt-3 font-mono text-xs text-cyan-200">
                  Reading live Solana Mainnet SPL balances → Pricing via CoinGecko MCP & On-Chain Oracle → Drafting Squads v4 Proposal…
                </p>
              </div>
            )}

            {treasuryReport && !treasuryLoading && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="lg:col-span-7 space-y-5">
                  <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                            treasuryReport.overallStatus === "COMPLIANT"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : treasuryReport.overallStatus === "ACTION REQUIRED"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {treasuryReport.overallStatus}
                        </span>
                        <h2 className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
                          {formatUsd(treasuryReport.totalValueUsd)}{" "}
                          <span className="text-xs font-normal text-slate-400">
                            Live Tracked NAV
                          </span>
                        </h2>
                        <div className="mt-1 font-mono text-xs text-slate-400">
                          Stablecoin Runway: {treasuryReport.stablecoinPct.toFixed(1)}% · Top
                          Volatile: {treasuryReport.topAssetSymbol} (
                          {treasuryReport.topAssetPct.toFixed(1)}%)
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={signSquadsAttestation}
                          className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                            signedAttestation
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                              : "border-purple-500/40 bg-purple-500/15 text-purple-200 hover:bg-purple-500/25"
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {signedAttestation
                            ? `Signed (${shortAddress(signedAttestation.signer)})`
                            : "Sign Policy Attestation"}
                        </button>
                        <button
                          onClick={() =>
                            copyText(
                              "squads",
                              JSON.stringify(
                                signedAttestation
                                  ? { ...treasuryReport.squadsProposalJson, solanaSignerAttestation: signedAttestation }
                                  : treasuryReport.squadsProposalJson,
                                null,
                                2
                              )
                            )
                          }
                          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#070b11] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/50"
                        >
                          {copiedId === "squads" ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy Squads JSON
                        </button>
                        <button
                          onClick={() =>
                            downloadJson(
                              `squads-v4-proposal-${treasuryReport.walletAddress.slice(0, 6)}.json`,
                              signedAttestation
                                ? { ...treasuryReport.squadsProposalJson, solanaSignerAttestation: signedAttestation }
                                : treasuryReport.squadsProposalJson
                            )
                          }
                          className="flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-300"
                        >
                          <Download className="h-3.5 w-3.5" /> Export Squads v4
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3.5 text-xs leading-relaxed text-slate-100">
                      {treasuryReport.executiveSummary}
                    </div>

                    {/* Policy Rule Checks */}
                    <div className="space-y-2">
                      {treasuryReport.policyChecks.map((pc, i) => {
                        const ev = treasuryReport.evidence.find((e) => e.id === pc.evidenceId);
                        return (
                          <div
                            key={i}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#070b11] px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-white">{pc.rule}</span>
                              <span className="ml-2 font-mono text-slate-500">
                                ({pc.threshold})
                              </span>
                            </div>
                            <div className="flex items-center gap-2 font-mono">
                              <span className="text-slate-200">{pc.actual}</span>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                                  pc.status === "PASS"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-rose-500/20 text-rose-300"
                                }`}
                              >
                                {pc.status}
                              </span>
                              {ev && (
                                <button
                                  onClick={() => setInspectEvidence(ev)}
                                  className="text-[10px] text-cyan-400 hover:underline"
                                >
                                  #{ev.id}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Actionable Rebalance Orders */}
                    {treasuryReport.rebalanceOrders.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                          Drafted Rebalance Action (Executable on Jupiter / Squads v4)
                        </h3>
                        {treasuryReport.rebalanceOrders.map((ord, idx) => (
                          <div
                            key={idx}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5"
                          >
                            <div>
                              <div className="flex items-center gap-2 font-mono text-sm font-bold text-white">
                                <ArrowRightLeft className="h-4 w-4 text-amber-400" />
                                Swap {ord.amountUi.toLocaleString()} {ord.fromSymbol} →{" "}
                                {ord.toSymbol} ({formatUsd(ord.estimatedUsd)})
                              </div>
                              <p className="mt-1 text-xs text-amber-200/80">{ord.reason}</p>
                              {ord.liveQuote && (
                                <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                                    Live Jupiter Quote: {ord.liveQuote.trancheInputUi} {ord.fromSymbol} → {formatUsd(ord.liveQuote.quotedOutUsdc)} USDC
                                  </span>
                                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-200">
                                    Impact {ord.liveQuote.priceImpactPct}%
                                  </span>
                                  {ord.liveQuote.routeLabels.length > 0 && (
                                    <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-cyan-300">
                                      Route: {ord.liveQuote.routeLabels.slice(0, 3).join(" → ")}
                                    </span>
                                  )}
                                  {ord.liveQuote.trancheCount > 1 && (
                                    <span className="rounded bg-purple-500/20 px-2 py-0.5 text-purple-200">
                                      TWAP: {ord.liveQuote.trancheCount.toLocaleString()} tranches
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                            <a
                              href={
                                ord.jupiterSwapUrl.startsWith("https://jup.ag/swap/")
                                  ? ord.jupiterSwapUrl
                                  : "https://jup.ag/"
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 rounded-lg bg-lime-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-lime-300"
                            >
                              Execute on Jupiter <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Live Holdings Breakdown */}
                    <div>
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                        Live On-Chain Vault Holdings ({treasuryReport.holdings.length} Valued Assets)
                      </h3>
                      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#070b11]">
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
                              <th className="px-3 py-2">Asset</th>
                              <th className="px-3 py-2 text-right">Balance</th>
                              <th className="px-3 py-2 text-right">Price</th>
                              <th className="px-3 py-2 text-right">Value USD</th>
                              <th className="px-3 py-2 text-right">Weight</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {treasuryReport.holdings.map((h) => (
                              <tr key={h.mint}>
                                <td className="px-3 py-2 font-sans">
                                  <span className="font-semibold text-white">{h.symbol}</span>
                                  {h.isStablecoin && (
                                    <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                                      STABLE
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-300">
                                  {h.balanceUi.toLocaleString(undefined, {
                                    maximumFractionDigits: 3,
                                  })}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-400">
                                  {formatUsd(h.priceUsd, false)}
                                </td>
                                <td className="px-3 py-2 text-right text-white font-semibold">
                                  {formatUsd(h.valueUsd)}
                                </td>
                                <td className="px-3 py-2 text-right text-cyan-300">
                                  {h.allocationPct.toFixed(1)}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 space-y-5">
                  <TraceTimeline
                    trace={treasuryReport.trace}
                    evidence={treasuryReport.evidence}
                    onInspectEvidence={setInspectEvidence}
                  />

                  <div className="rounded-xl border border-slate-800 bg-[#0b1018] p-4">
                    <div className="mb-2 font-mono text-[11px] uppercase text-slate-400">
                      Squads v4 Multisig Proposal Preview
                    </div>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-slate-800 bg-[#05080c] p-3 font-mono text-[10px] text-cyan-200">
                      {JSON.stringify(
                        signedAttestation
                          ? { ...treasuryReport.squadsProposalJson, solanaSignerAttestation: signedAttestation }
                          : treasuryReport.squadsProposalJson,
                        null,
                        2
                      )}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Footer Attribution */}
      <footer className="border-t border-slate-800/80 bg-[#05080c] py-5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 text-xs text-slate-400 sm:px-6">
          <div>
            <span className="font-semibold text-white">GeckoSentry</span> · Built for{" "}
            <span className="text-slate-300">
              Long Tail: AI Agents with CoinGecko Data (Superteam Earn)
            </span>
          </div>
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noreferrer"
            className="rounded-full border border-lime-500/30 bg-lime-500/10 px-3 py-1 font-mono text-[11px] text-lime-300 hover:bg-lime-500/20"
          >
            Powered by CoinGecko API & Official MCP Server ↗
          </a>
        </div>
      </footer>

      <EvidenceDrawer
        evidence={inspectEvidence}
        onClose={() => setInspectEvidence(null)}
      />
    </div>
  );
}
