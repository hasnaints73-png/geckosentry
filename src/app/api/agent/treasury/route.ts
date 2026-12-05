import { NextRequest, NextResponse } from "next/server";
import { runTreasuryPolicyAgent } from "@/lib/agents";
import {
  checkRateLimit,
  clampFiniteNumber,
  isValidBase58SolanaAddress,
  SafeUserError,
  toSanitizedErrorResponse,
} from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "treasury", 15, 60_000);
  if (limited) return limited;

  try {
    const body = (await req.json().catch(() => null)) as {
      walletAddress?: unknown;
      minStablecoinPct?: unknown;
      maxSingleAssetPct?: unknown;
      minPoolLiquidityUsd?: unknown;
    } | null;

    if (!body || typeof body.walletAddress !== "string") {
      throw new SafeUserError("Provide a Solana wallet or Squads Multisig Vault address.", 400);
    }
    const wallet = body.walletAddress.trim();
    if (!isValidBase58SolanaAddress(wallet)) {
      throw new SafeUserError("Invalid base58 Solana wallet or Squads Vault address.", 400);
    }

    const report = await runTreasuryPolicyAgent(wallet, {
      minStablecoinPct: clampFiniteNumber(body.minStablecoinPct, 30, 0, 100),
      maxSingleAssetPct: clampFiniteNumber(body.maxSingleAssetPct, 40, 1, 100),
      minPoolLiquidityUsd: clampFiniteNumber(body.minPoolLiquidityUsd, 25_000, 0, 1_000_000_000_000),
    });
    return NextResponse.json(report);
  } catch (err) {
    return toSanitizedErrorResponse(err, "Treasury policy evaluation encountered an upstream error.");
  }
}
