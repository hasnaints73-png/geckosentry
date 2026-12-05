import { NextResponse } from "next/server";
import { getLiveDiscoveryPresets } from "@/lib/agents";

export const dynamic = "force-dynamic";

export async function GET() {
  const presets = await getLiveDiscoveryPresets();
  return NextResponse.json({ presets });
}
