import { NextRequest, NextResponse } from "next/server";
import { runWhyMovedAgent } from "@/lib/agents";
import { checkRateLimit, SafeUserError, toSanitizedErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "why-moved", 20, 60_000);
  if (limited) return limited;

  try {
    const body = (await req.json().catch(() => ({}))) as { query?: unknown };
    let query: string | undefined;
    if (body?.query !== undefined && body?.query !== null && body?.query !== "") {
      if (typeof body.query !== "string") {
        throw new SafeUserError("Query must be a valid string.", 400);
      }
      const trimmed = body.query.trim();
      if (trimmed.length > 80) {
        throw new SafeUserError("Query must be 80 characters or fewer.", 400);
      }
      query = trimmed || undefined;
    }
    const report = await runWhyMovedAgent(query);
    return NextResponse.json(report);
  } catch (err) {
    return toSanitizedErrorResponse(err, "Move-attribution agent encountered an upstream error.");
  }
}
