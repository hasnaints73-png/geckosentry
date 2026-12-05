import { getLiveDiscoveryPresets, runDueDiligenceAgent } from "@/lib/agents";
import { GeckoSentryApp } from "@/components/GeckoSentryApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const presets = await getLiveDiscoveryPresets();
  const defaultQuery = presets[0]?.poolAddress || "BONK";
  const initialDdReport = await runDueDiligenceAgent(defaultQuery).catch(() => null);

  return <GeckoSentryApp initialPresets={presets} initialDdReport={initialDdReport} />;
}
