export type TransportKind =
  | "CoinGecko MCP"
  | "CoinGecko API"
  | "Solana RPC"
  | "Jupiter Quote";

export interface EvidenceItem {
  id: string; // e.g. "E1", "E2"
  label: string;
  transport: TransportKind;
  endpoint: string;
  timestamp: string;
  durationMs: number;
  summary: string;
  rawPreview: unknown;
}

export interface AgentTraceStep {
  step: number;
  title: string;
  tool: string;
  transport: TransportKind;
  status: "verified" | "fallback";
  durationMs: number;
  detail: string;
  evidenceId: string;
}

export interface CitedClaim {
  heading: string;
  text: string;
  severity: "positive" | "neutral" | "warning" | "critical";
  evidenceIds: string[];
}

export interface DueDiligenceReport {
  agentId: "DD-01";
  generatedAt: string;
  synthesisEngine: "Gemini Grounded" | "Deterministic Grounded";
  mcpServerVersion: string | null;
  target: {
    query: string;
    poolName: string;
    poolAddress: string;
    baseSymbol: string;
    baseName: string;
    baseAddress: string;
    dexName: string;
    priceUsd: number;
    priceChange24h: number;
    reserveUsd: number;
    volume24hUsd: number;
    fdvUsd: number | null;
    ageHours: number | null;
    uniqueTraders24h: number;
    buyPressurePct: number;
  };
  verdict: "APPROVE (LOW RISK)" | "CAUTION (MODERATE RISK)" | "REJECT (HIGH RISK)";
  riskScore: number; // 0-100 where 100 is safest
  executiveSummary: string;
  claims: CitedClaim[];
  solanaAudit: {
    mintRevoked: boolean;
    freezeRevoked: boolean;
    isToken2022: boolean;
    decimals: number | null;
    supplyUi: number | null;
    verified: boolean;
  };
  tradeForensics: {
    sampledTrades: number;
    uniqueWallets: number;
    top3WalletSharePct: number;
    anomalousTrades: number;
    organicScore: number;
  };
  candles: { label: string; close: number; volume: number }[];
  trace: AgentTraceStep[];
  evidence: EvidenceItem[];
}

export interface WhaleTradeProof {
  txHash: string;
  timestamp: string;
  kind: "buy" | "sell";
  volumeUsd: number;
  wallet: string;
  isAnomalous: boolean;
}

export interface WhyMovedReport {
  agentId: "MOVE-02";
  generatedAt: string;
  synthesisEngine: "Gemini Grounded" | "Deterministic Grounded";
  mcpServerVersion: string | null;
  target: {
    poolName: string;
    poolAddress: string;
    baseSymbol: string;
    baseAddress: string;
    dexName: string;
    priceUsd: number;
    change1h: number;
    change6h: number;
    change24h: number;
    volume1hUsd: number;
    volume24hUsd: number;
    reserveUsd: number;
    buys1h: number;
    sells1h: number;
    buys24h: number;
    sells24h: number;
  };
  moveDirection: "SURGING" | "DUMPING" | "CHOPPY / FLAT";
  primaryCatalyst: string;
  executiveBrief: string;
  claims: CitedClaim[];
  whaleTrades: WhaleTradeProof[];
  sectorContext: { name: string; change24h: number }[];
  candles: { label: string; close: number; volume: number }[];
  trace: AgentTraceStep[];
  evidence: EvidenceItem[];
}

export interface TreasuryPolicyInput {
  minStablecoinPct: number;
  maxSingleAssetPct: number;
  minPoolLiquidityUsd: number;
}

export interface TreasuryHolding {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  balanceUi: number;
  priceUsd: number;
  valueUsd: number;
  allocationPct: number;
  isStablecoin: boolean;
  priceChange24h: number | null;
}

export interface PolicyCheckResult {
  rule: string;
  threshold: string;
  actual: string;
  status: "PASS" | "BREACH";
  evidenceId: string;
}

export interface RebalanceOrder {
  action: "SWAP";
  fromSymbol: string;
  fromMint: string;
  toSymbol: string;
  toMint: string;
  amountUi: number;
  estimatedUsd: number;
  reason: string;
  jupiterSwapUrl: string;
  liveQuote?: {
    trancheInputUi: number;
    trancheCount: number;
    quotedOutUsdc: number;
    priceImpactPct: number;
    routeLabels: string[];
    slippageBps: number;
  } | null;
}

export interface TreasuryPolicyReport {
  agentId: "TREASURY-03";
  generatedAt: string;
  synthesisEngine: "Gemini Grounded" | "Deterministic Grounded";
  mcpServerVersion: string | null;
  walletAddress: string;
  policy: TreasuryPolicyInput;
  totalValueUsd: number;
  solBalance: number;
  stablecoinPct: number;
  topAssetSymbol: string;
  topAssetPct: number;
  overallStatus: "COMPLIANT" | "ACTION REQUIRED" | "CRITICAL BREACH";
  executiveSummary: string;
  holdings: TreasuryHolding[];
  policyChecks: PolicyCheckResult[];
  rebalanceOrders: RebalanceOrder[];
  squadsProposalJson: Record<string, unknown>;
  trace: AgentTraceStep[];
  evidence: EvidenceItem[];
}

export interface DiscoveryPreset {
  poolAddress: string;
  name: string;
  baseSymbol: string;
  baseAddress: string;
  dexName: string;
  priceUsd: number;
  change24h: number;
  volume24hUsd: number;
  reserveUsd: number;
}
