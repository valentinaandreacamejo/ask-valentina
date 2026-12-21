/** Central configuration: every limit lives here, so it is easy to find and to defend. */

export const MODEL = 'claude-haiku-5-5';

/**
 * Output cap per reply. Replies are meant to be 2–4 sentences, but on Haiku 5.5
 * adaptive thinking counts towards max_tokens, so the cap leaves room for it.
 */
export const MAX_OUTPUT_TOKENS = 1024;

/** Request timeout towards the Claude API, in milliseconds. */
export const API_TIMEOUT_MS = 60_000;

export interface InputLimits {
  maxBodyBytes: number;
  maxMessages: number;
  maxMessageChars: number;
  maxTotalChars: number;
}

export const INPUT_LIMITS: Readonly<InputLimits> = {
  /** Raw body size, checked before parsing. */
  maxBodyBytes: 32 * 1024,
  /** Messages in one conversation (user + assistant turns). */
  maxMessages: 20,
  /** Characters in a single message. */
  maxMessageChars: 1_000,
  /** Characters across the whole conversation. */
  maxTotalChars: 8_000,
};

export const RATE_LIMIT = {
  /** Requests allowed per IP… */
  limit: 10,
  /** …within this sliding window. */
  windowMs: 60 * 60 * 1000,
  /** Upper bound on tracked IPs, so memory stays bounded. */
  maxKeys: 10_000,
} as const;

export const DEFAULT_ALLOWED_ORIGINS = [
  'https://valentinacamejo.com',
  'https://www.valentinacamejo.com',
  'http://localhost:4200',
] as const;

/** Origins allowed to call the API: ALLOWED_ORIGINS (comma-separated) or the defaults. */
export function getAllowedOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const fromEnv = env.ALLOWED_ORIGINS?.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return fromEnv && fromEnv.length > 0 ? fromEnv : [...DEFAULT_ALLOWED_ORIGINS];
}
