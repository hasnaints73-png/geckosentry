import { NextRequest, NextResponse } from "next/server";
import { runWhyMovedAgent } from "@/lib/agents";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { query?: string };
    const report = await runWhyMovedAgent(body?.query?.trim() || undefined);
    return NextResponse.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Move-attribution agent failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
