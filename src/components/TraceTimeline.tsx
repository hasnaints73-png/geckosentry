"use client";

import { CheckCircle2, Cpu, FileSearch } from "lucide-react";
import { AgentTraceStep, EvidenceItem } from "@/lib/types";

interface TraceTimelineProps {
  trace: AgentTraceStep[];
  evidence: EvidenceItem[];
  onInspectEvidence: (item: EvidenceItem) => void;
}

export function TraceTimeline({
  trace,
  evidence,
  onInspectEvidence,
}: TraceTimelineProps) {
  const byId = new Map(evidence.map((e) => [e.id, e]));

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0b1018] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
          <Cpu className="h-4 w-4 text-cyan-400" />
          Live Agent Tool Trace ({trace.length} Verified Calls)
        </div>
        <span className="font-mono text-[10px] text-slate-500">
          Click any step to inspect raw JSON
        </span>
      </div>

      <div className="space-y-2">
        {trace.map((t) => {
          const ev = byId.get(t.evidenceId);
          return (
            <button
              key={t.step}
              onClick={() => ev && onInspectEvidence(ev)}
              className="w-full text-left rounded-lg border border-slate-800/80 bg-[#070b11] px-3 py-2.5 hover:border-cyan-500/40 transition flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] font-bold text-slate-400">
                      0{t.step}
                    </span>
                    <span className="text-xs font-semibold text-slate-100">{t.title}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        t.transport === "CoinGecko MCP"
                          ? "bg-purple-500/20 text-purple-300"
                          : t.transport === "Solana RPC"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : t.transport === "Jupiter Quote"
                          ? "bg-cyan-500/20 text-cyan-300"
                          : "bg-lime-500/20 text-lime-300"
                      }`}
                    >
                      {t.transport}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                    {t.detail}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 font-mono text-[10px]">
                <span className="text-slate-500">{t.durationMs}ms</span>
                <span className="flex items-center gap-1 rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
                  <FileSearch className="h-3 w-3" /> #{t.evidenceId}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
