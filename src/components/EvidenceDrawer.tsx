"use client";

import { X, CheckCircle2, Clock, Terminal } from "lucide-react";
import { EvidenceItem } from "@/lib/types";

interface EvidenceDrawerProps {
  evidence: EvidenceItem | null;
  onClose: () => void;
}

export function EvidenceDrawer({ evidence, onClose }: EvidenceDrawerProps) {
  if (!evidence) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="h-full w-full max-w-xl overflow-y-auto border-l border-slate-800 bg-[#0a0f16] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-cyan-500/20 px-2 py-0.5 font-mono text-xs font-bold text-cyan-300">
                #{evidence.id}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  evidence.transport === "CoinGecko MCP"
                    ? "bg-purple-500/20 text-purple-300"
                    : evidence.transport === "Solana RPC"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-lime-500/20 text-lime-300"
                }`}
              >
                {evidence.transport}
              </span>
            </div>
            <h3 className="mt-2 text-lg font-bold text-white">{evidence.label}</h3>
            <p className="mt-1 font-mono text-[11px] text-slate-400 break-all">
              {evidence.endpoint}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-800 bg-[#101826] p-2 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> Zero-Hallucination Verified
            </span>
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" /> {evidence.durationMs}ms
            </span>
            <span>{new Date(evidence.timestamp).toUTCString()}</span>
          </div>

          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-4 text-xs leading-relaxed text-cyan-100">
            <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-cyan-400">
              Extracted Ground Truth
            </div>
            {evidence.summary}
          </div>

          <div>
            <div className="mb-2 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-slate-400">
              <Terminal className="h-3.5 w-3.5 text-lime-400" /> Raw Upstream Payload
            </div>
            <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-[#05080c] p-4 font-mono text-[11px] leading-relaxed text-lime-200/90">
              {JSON.stringify(evidence.rawPreview, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
