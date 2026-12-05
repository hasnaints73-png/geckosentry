import { NextRequest, NextResponse } from "next/server";
import { runDueDiligenceAgent } from "@/lib/agents";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { query?: string };
    const query = body?.query?.trim();
    if (!query) {
      return NextResponse.json(
        { error: "Provide a Solana token ticker, mint address, or pool address." },
        { status: 400 }
      );
    }
    const report = await runDueDiligenceAgent(query);
    return NextResponse.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Due-Diligence agent failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
