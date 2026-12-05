import { NextRequest, NextResponse } from "next/server";
import { runTreasuryPolicyAgent } from "@/lib/agents";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      walletAddress?: string;
      minStablecoinPct?: number;
      maxSingleAssetPct?: number;
      minPoolLiquidityUsd?: number;
    };
    const wallet = body?.walletAddress?.trim();
    if (!wallet) {
      return NextResponse.json(
        { error: "Provide a Solana wallet or Squads Multisig Vault address." },
        { status: 400 }
      );
    }
    const report = await runTreasuryPolicyAgent(wallet, {
      minStablecoinPct: Number(body.minStablecoinPct ?? 30),
      maxSingleAssetPct: Number(body.maxSingleAssetPct ?? 40),
      minPoolLiquidityUsd: Number(body.minPoolLiquidityUsd ?? 25_000),
    });
    return NextResponse.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Treasury policy agent failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
