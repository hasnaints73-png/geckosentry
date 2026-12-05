import { NextRequest, NextResponse } from "next/server";
import { runDueDiligenceAgent } from "@/lib/agents";
import { checkRateLimit, SafeUserError, toSanitizedErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "dd", 20, 60_000);
  if (limited) return limited;

  try {
    const body = (await req.json().catch(() => null)) as { query?: unknown } | null;
    if (!body || typeof body.query !== "string") {
      throw new SafeUserError("Provide a Solana token ticker, mint address, or pool address.", 400);
    }
    const query = body.query.trim();
    if (!query || query.length > 80) {
      throw new SafeUserError("Query must be between 1 and 80 characters.", 400);
    }
    const report = await runDueDiligenceAgent(query);
    return NextResponse.json(report);
  } catch (err) {
    return toSanitizedErrorResponse(err, "Due-Diligence agent encountered an upstream error.");
  }
}
