import { NextRequest, NextResponse } from "next/server";

// Sliding-window in-memory rate limiter (bounded map to prevent memory growth)
interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();
const MAX_RATE_KEYS = 2000;

export function getClientIp(req: NextRequest): string {
  const vercelIp = req.headers.get("x-vercel-forwarded-for");
  if (vercelIp) return vercelIp.split(",")[0].trim().slice(0, 64);
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return "anonymous";
}

export function checkRateLimit(
  req: NextRequest,
  bucketName: string,
  maxRequests = 20,
  windowMs = 60_000
): NextResponse | null {
  const now = Date.now();
  const key = `${bucketName}:${getClientIp(req)}`;

  // Prune expired buckets if map grows large
  if (rateBuckets.size > MAX_RATE_KEYS) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
    if (rateBuckets.size > MAX_RATE_KEYS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
  }

  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }

  if (existing.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait briefly before running another agent request." },
      { status: 429, headers: { "Retry-After": String(retryAfterSec) } }
    );
  }

  existing.count += 1;
  return null;
}

export function sanitizeUntrustedMetadata(value: string | null | undefined, maxLen = 40): string {
  if (!value || typeof value !== "string") return "";
  // Strip control chars, newlines, quotes/brackets commonly used in prompt injection, collapse spaces
  const cleaned = value
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, " ")
    .replace(/[`<>{}\[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxLen);
}

export function isValidBase58SolanaAddress(value: string | null | undefined): boolean {
  return typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

export function clampFiniteNumber(
  raw: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === "" || raw === null || raw === undefined) return fallback;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export class SafeUserError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function toSanitizedErrorResponse(err: unknown, fallbackMessage: string): NextResponse {
  if (err instanceof SafeUserError) {
    return NextResponse.json({ error: err.message }, { status: err.statusCode });
  }
  // Log internally on server without leaking upstream paths/bodies to external callers
  console.error("[GeckoSentry API Error]", err instanceof Error ? err.message : String(err));
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}
