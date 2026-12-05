// Live JSON-RPC 2.0 Streamable HTTP client for CoinGecko's official MCP Server

interface McpSession {
  endpoint: string;
  sessionId: string | null;
  serverVersion: string;
  tools: string[];
  createdAt: number;
}

let cachedSession: McpSession | null = null;

function getMcpConfig() {
  const tier = process.env.COINGECKO_API_TIER === "pro" ? "pro" : "demo";
  const key = process.env.COINGECKO_API_KEY?.trim() || "";
  const endpoint =
    tier === "pro" && key
      ? "https://mcp.pro-api.coingecko.com/mcp"
      : "https://mcp.api.coingecko.com/mcp";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (tier === "pro" && key) {
    headers["x-cg-pro-api-key"] = key;
  }
  return { endpoint, headers, tier };
}

function parseSseOrJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  const lines = trimmed.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith("data:")) {
      try {
        return JSON.parse(line.slice(5).trim()) as Record<string, unknown>;
      } catch {
        // continue
      }
    }
  }
  return null;
}

export async function ensureMcpSession(): Promise<McpSession | null> {
  if (cachedSession && Date.now() - cachedSession.createdAt < 300_000) {
    return cachedSession;
  }

  const { endpoint, headers } = getMcpConfig();
  try {
    const initRes = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "geckosentry-solana-agent", version: "1.0.0" },
        },
      }),
      signal: AbortSignal.timeout(7000),
    });

    if (!initRes.ok) return null;
    const sessionId = initRes.headers.get("mcp-session-id");
    const initParsed = parseSseOrJson(await initRes.text()) as {
      result?: { serverInfo?: { name?: string; version?: string } };
    } | null;

    const serverName = initParsed?.result?.serverInfo?.name || "coingecko_mcp";
    const serverVer = initParsed?.result?.serverInfo?.version || "live";

    cachedSession = {
      endpoint,
      sessionId,
      serverVersion: `${serverName}@${serverVer}`,
      tools: ["execute", "search_docs"],
      createdAt: Date.now(),
    };
    return cachedSession;
  } catch {
    return null;
  }
}

export async function callCoinGeckoMcpExecute(code: string): Promise<{
  ok: boolean;
  endpoint: string;
  serverVersion: string | null;
  durationMs: number;
  data: unknown;
}> {
  const started = Date.now();
  const { endpoint, headers } = getMcpConfig();

  try {
    const session = await ensureMcpSession();
    if (!session) {
      return {
        ok: false,
        endpoint,
        serverVersion: null,
        durationMs: Date.now() - started,
        data: null,
      };
    }

    const reqHeaders: Record<string, string> = { ...headers };
    if (session.sessionId) {
      reqHeaders["mcp-session-id"] = session.sessionId;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: {
          name: "execute",
          arguments: { code },
        },
      }),
      signal: AbortSignal.timeout(9000),
    });

    const text = await res.text();
    if (!res.ok) {
      cachedSession = null;
      return {
        ok: false,
        endpoint,
        serverVersion: session.serverVersion,
        durationMs: Date.now() - started,
        data: null,
      };
    }

    const parsed = parseSseOrJson(text) as {
      result?: { content?: { type: string; text?: string }[]; isError?: boolean };
    } | null;

    if (!parsed?.result || parsed.result.isError) {
      return {
        ok: false,
        endpoint,
        serverVersion: session.serverVersion,
        durationMs: Date.now() - started,
        data: null,
      };
    }

    const rawText = parsed.result.content?.[0]?.text || "";
    let payload: unknown = rawText;
    try {
      const json = JSON.parse(rawText);
      payload = json?.result !== undefined ? json.result : json;
    } catch {
      // keep rawText
    }

    return {
      ok: true,
      endpoint,
      serverVersion: session.serverVersion,
      durationMs: Date.now() - started,
      data: payload,
    };
  } catch {
    return {
      ok: false,
      endpoint,
      serverVersion: null,
      durationMs: Date.now() - started,
      data: null,
    };
  }
}
