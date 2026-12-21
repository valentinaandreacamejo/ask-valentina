import { describe, expect, it } from 'vitest';
import { getClientIp, InMemoryRateLimiter } from '../lib/rate-limit.js';

const HOUR = 60 * 60 * 1000;

function createLimiter(options: { limit?: number; maxKeys?: number } = {}) {
  let now = 1_000_000;
  const limiter = new InMemoryRateLimiter({
    limit: options.limit ?? 10,
    windowMs: HOUR,
    maxKeys: options.maxKeys,
    now: () => now,
  });
  return {
    limiter,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('InMemoryRateLimiter', () => {
  it('allows 10 requests per hour and blocks the 11th', async () => {
    const { limiter } = createLimiter();
    for (let i = 1; i <= 10; i++) {
      const result = await limiter.check('1.1.1.1');
      expect(result).toEqual({ allowed: true, remaining: 10 - i, retryAfterSeconds: 0 });
    }
    const blocked = await limiter.check('1.1.1.1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(3600);
  });

  it('keeps IPs independent', async () => {
    const { limiter } = createLimiter({ limit: 1 });
    expect((await limiter.check('1.1.1.1')).allowed).toBe(true);
    expect((await limiter.check('1.1.1.1')).allowed).toBe(false);
    expect((await limiter.check('2.2.2.2')).allowed).toBe(true);
  });

  it('frees a slot when the oldest request leaves the sliding window', async () => {
    const { limiter, advance } = createLimiter({ limit: 2 });
    await limiter.check('ip'); // t = 0
    advance(30 * 60 * 1000);
    await limiter.check('ip'); // t = 30 min

    const blocked = await limiter.check('ip');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(30 * 60); // first request expires at t = 60 min

    advance(30 * 60 * 1000 + 1);
    expect((await limiter.check('ip')).allowed).toBe(true); // only the first one expired…
    expect((await limiter.check('ip')).allowed).toBe(false); // …so the window is full again
  });

  it('does not count blocked requests against the window', async () => {
    const { limiter, advance } = createLimiter({ limit: 1 });
    await limiter.check('ip');
    for (let i = 0; i < 5; i++) await limiter.check('ip'); // all blocked
    advance(HOUR + 1);
    expect((await limiter.check('ip')).allowed).toBe(true);
  });

  it('keeps memory bounded by evicting expired, then least recent keys', async () => {
    const { limiter, advance } = createLimiter({ limit: 5, maxKeys: 3 });
    await limiter.check('old');
    advance(HOUR + 1);
    await limiter.check('a');
    await limiter.check('b');
    await limiter.check('c'); // 4 keys > 3: "old" has expired and is dropped
    expect(limiter.size).toBe(3);

    await limiter.check('d'); // nothing expired: the least recent ("a") is dropped
    expect(limiter.size).toBe(3);
    // "a" starts from zero again, "d" kept its request.
    expect((await limiter.check('d')).remaining).toBe(3);
  });
});

describe('getClientIp', () => {
  it('uses the first entry of x-forwarded-for', () => {
    const request = new Request('http://x', { headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' } });
    expect(getClientIp(request)).toBe('203.0.113.7');
  });

  it('falls back to x-real-ip, then to "unknown"', () => {
    expect(getClientIp(new Request('http://x', { headers: { 'x-real-ip': '198.51.100.2' } }))).toBe('198.51.100.2');
    expect(getClientIp(new Request('http://x'))).toBe('unknown');
  });
});
