const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";
const SPL_TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

export const KNOWN_MINTS: Record<
  string,
  { symbol: string; name: string; isStablecoin: boolean; cgId?: string }
> = {
  [SOL_MINT]: { symbol: "SOL", name: "Solana", isStablecoin: false, cgId: "solana" },
  [USDC_MINT]: { symbol: "USDC", name: "USD Coin", isStablecoin: true, cgId: "usd-coin" },
  [USDT_MINT]: { symbol: "USDT", name: "Tether USD", isStablecoin: true, cgId: "tether" },
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": {
    symbol: "PYUSD",
    name: "PayPal USD",
    isStablecoin: true,
    cgId: "paypal-usd",
  },
  USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA: {
    symbol: "USDS",
    name: "USDS",
    isStablecoin: true,
    cgId: "usds",
  },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: {
    symbol: "JUP",
    name: "Jupiter",
    isStablecoin: false,
    cgId: "jupiter-exchange-solana",
  },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
    symbol: "BONK",
    name: "Bonk",
    isStablecoin: false,
    cgId: "bonk",
  },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: {
    symbol: "WIF",
    name: "dogwifhat",
    isStablecoin: false,
    cgId: "dogwifcoin",
  },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: {
    symbol: "JitoSOL",
    name: "Jito Staked SOL",
    isStablecoin: false,
    cgId: "jito-staked-sol",
  },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: {
    symbol: "mSOL",
    name: "Marinade Staked SOL",
    isStablecoin: false,
    cgId: "msol",
  },
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R": {
    symbol: "RAY",
    name: "Raydium",
    isStablecoin: false,
    cgId: "raydium",
  },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: {
    symbol: "PYTH",
    name: "Pyth Network",
    isStablecoin: false,
    cgId: "pyth-network",
  },
  "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN": {
    symbol: "TRUMP",
    name: "Official Trump",
    isStablecoin: false,
    cgId: "official-trump",
  },
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": {
    symbol: "WBTC",
    name: "Wrapped BTC (Wormhole)",
    isStablecoin: false,
    cgId: "wrapped-bitcoin",
  },
  cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij: {
    symbol: "cbBTC",
    name: "Coinbase Wrapped BTC",
    isStablecoin: false,
    cgId: "coinbase-wrapped-btc",
  },
};

function rpcUrl(): string {
  return process.env.SOLANA_RPC_URL || DEFAULT_RPC;
}

export async function inspectSolanaMintRpc(mintAddress: string): Promise<{
  verified: boolean;
  mintRevoked: boolean;
  freezeRevoked: boolean;
  isToken2022: boolean;
  decimals: number | null;
  supplyUi: number | null;
  raw: unknown;
  durationMs: number;
}> {
  const started = Date.now();
  try {
    const res = await fetch(rpcUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getAccountInfo",
        params: [mintAddress, { encoding: "jsonParsed" }],
      }),
      signal: AbortSignal.timeout(7000),
    });
    const json = (await res.json()) as {
      result?: {
        value?: {
          owner?: string;
          data?: {
            parsed?: {
              info?: {
                decimals?: number;
                mintAuthority?: string | null;
                freezeAuthority?: string | null;
                supply?: string;
              };
            };
          };
        };
      };
    };
    const val = json?.result?.value;
    const info = val?.data?.parsed?.info;
    if (!val || !info) {
      return {
        verified: false,
        mintRevoked: false,
        freezeRevoked: false,
        isToken2022: false,
        decimals: null,
        supplyUi: null,
        raw: json,
        durationMs: Date.now() - started,
      };
    }

    const decimals = typeof info.decimals === "number" ? info.decimals : null;
    const rawSupply = info.supply ? Number(info.supply) : null;
    const supplyUi =
      rawSupply !== null && decimals !== null && Number.isFinite(rawSupply)
        ? rawSupply / Math.pow(10, decimals)
        : null;

    return {
      verified: true,
      mintRevoked: (info.mintAuthority ?? null) === null,
      freezeRevoked: (info.freezeAuthority ?? null) === null,
      isToken2022: val.owner === TOKEN_2022_PROGRAM,
      decimals,
      supplyUi,
      raw: { owner: val.owner, ...info },
      durationMs: Date.now() - started,
    };
  } catch {
    return {
      verified: false,
      mintRevoked: false,
      freezeRevoked: false,
      isToken2022: false,
      decimals: null,
      supplyUi: null,
      raw: { error: "RPC timeout" },
      durationMs: Date.now() - started,
    };
  }
}

export interface RawSplHolding {
  mint: string;
  balanceUi: number;
  decimals: number;
}

export async function readSolanaWalletOnchain(walletAddress: string): Promise<{
  solBalance: number;
  splTokens: RawSplHolding[];
  durationMs: number;
  rawSummary: unknown;
}> {
  const started = Date.now();
  const url = rpcUrl();

  const [balRes, tokRes] = await Promise.all([
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getBalance",
        params: [walletAddress],
      }),
      signal: AbortSignal.timeout(8000),
    }),
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "getTokenAccountsByOwner",
        params: [
          walletAddress,
          { programId: SPL_TOKEN_PROGRAM },
          { encoding: "jsonParsed" },
        ],
      }),
      signal: AbortSignal.timeout(9000),
    }),
  ]);

  const balJson = (await balRes.json()) as {
    result?: { value?: number };
    error?: { message?: string };
  };
  if (balJson.error) {
    throw new Error(`Solana RPC error: ${balJson.error.message || "Invalid wallet address"}`);
  }

  const solBalance = (balJson?.result?.value || 0) / 1e9;

  const tokJson = (await tokRes.json()) as {
    result?: {
      value?: {
        account?: {
          data?: {
            parsed?: {
              info?: {
                mint?: string;
                tokenAmount?: { uiAmount?: number | null; decimals?: number };
              };
            };
          };
        };
      }[];
    };
  };

  const merged = new Map<string, RawSplHolding>();
  for (const item of tokJson?.result?.value || []) {
    const info = item?.account?.data?.parsed?.info;
    const mint = info?.mint;
    const uiAmount = Number(info?.tokenAmount?.uiAmount || 0);
    const decimals = Number(info?.tokenAmount?.decimals || 0);
    if (!mint || !Number.isFinite(uiAmount) || uiAmount <= 0) continue;
    const prev = merged.get(mint);
    if (prev) {
      prev.balanceUi += uiAmount;
    } else {
      merged.set(mint, { mint, balanceUi: uiAmount, decimals });
    }
  }

  // Prioritize known liquid tokens first, then largest balances (cap to 25 for fast pricing)
  const splTokens = Array.from(merged.values())
    .sort((a, b) => {
      const aKnown = KNOWN_MINTS[a.mint] ? 1 : 0;
      const bKnown = KNOWN_MINTS[b.mint] ? 1 : 0;
      if (aKnown !== bKnown) return bKnown - aKnown;
      return b.balanceUi - a.balanceUi;
    })
    .slice(0, 25);

  return {
    solBalance,
    splTokens,
    durationMs: Date.now() - started,
    rawSummary: {
      walletAddress,
      lamports: balJson?.result?.value || 0,
      solBalance,
      nonZeroSplAccountsFound: merged.size,
      topMintsSampled: splTokens.slice(0, 8),
    },
  };
}
