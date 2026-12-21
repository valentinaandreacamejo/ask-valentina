export interface RateLimitResult {
  allowed: boolean;
  /** Requests still available in the current window. */
  remaining: number;
  /** Seconds until the next request is allowed (0 when allowed). */
  retryAfterSeconds: number;
}

/**
 * Anything that can decide whether a key (an IP) may make another request.
 * Async on purpose: a shared store (e.g. Redis) can implement the same
 * interface later without touching the handler.
 */
export interface RateLimiter {
  check(key: string): Promise<RateLimitResult>;
}

export interface InMemoryRateLimiterOptions {
  limit: number;
  windowMs: number;
  /** Upper bound on tracked keys, so memory stays bounded under many IPs. */
  maxKeys?: number;
  /** Injectable clock, for tests. */
  now?: () => number;
}

/**
 * Sliding-window log, kept in memory.
 *
 * Trade-off: each serverless instance has its own memory and a cold start
 * resets it, so this is best-effort. It stops casual abuse from one IP; the
 * hard ceiling on cost is the spend limit set in the Anthropic Console.
 * Fluid compute reuses warm instances, so in practice it holds better than
 * "one instance per request" would suggest.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(options: InMemoryRateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxKeys = options.maxKeys ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  async check(key: string): Promise<RateLimitResult> {
    const now = this.now();
    const windowStart = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((timestamp) => timestamp > windowStart);

    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      // The oldest request in the window is the next one to expire.
      const oldest = recent[0] ?? now;
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)),
      };
    }

    recent.push(now);
    // Delete then set, so the Map's insertion order tracks recent activity.
    this.hits.delete(key);
    this.hits.set(key, recent);
    this.evictIfNeeded(windowStart);

    return { allowed: true, remaining: this.limit - recent.length, retryAfterSeconds: 0 };
  }

  /** Number of tracked keys (for tests and diagnostics). */
  get size(): number {
    return this.hits.size;
  }

  private evictIfNeeded(windowStart: number): void {
    if (this.hits.size <= this.maxKeys) return;

    // First drop keys whose requests have all expired…
    for (const [key, timestamps] of this.hits) {
      if (timestamps.every((timestamp) => timestamp <= windowStart)) this.hits.delete(key);
    }
    // …then, if still too many, the least recently active ones.
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break;
      this.hits.delete(key);
    }
  }
}

/**
 * Client IP as seen by Vercel. The platform overwrites x-forwarded-for with the
 * real client address, so the first entry cannot be spoofed by the caller.
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown';
}
