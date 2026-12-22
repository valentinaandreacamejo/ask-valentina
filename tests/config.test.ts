import { describe, expect, it } from 'vitest';
import { getRateLimit } from '../lib/config.js';

describe('getRateLimit', () => {
  it('defaults to 10 requests per hour', () => {
    expect(getRateLimit({})).toMatchObject({ limit: 10, windowMs: 60 * 60 * 1000 });
  });

  it('reads the limit from RATE_LIMIT_PER_HOUR', () => {
    expect(getRateLimit({ RATE_LIMIT_PER_HOUR: ' 1000 ' }).limit).toBe(1000);
  });

  it.each(['', '0', '-5', '1.5', 'abc', '10x', 'Infinity', '9'.repeat(400)])('keeps the default for "%s"', (value) => {
    expect(getRateLimit({ RATE_LIMIT_PER_HOUR: value }).limit).toBe(10);
  });
});
