import { InjectionToken } from '@angular/core';

/** Full URL of POST /api/chat. The host app provides it, so the widget works on any site. */
export const CHAT_API_URL = new InjectionToken<string>('CHAT_API_URL');

/** Retry policy of ChatStreamService. */
export const CHAT_RETRY = {
  /** Attempts after the first one. Those that reach the API count towards its hourly limit. */
  maxRetries: 2,
  /** Wait before the first retry; it doubles before the second. */
  baseDelayMs: 1_000,
  /** Random variation of each wait: 0.2 means ±20%. */
  jitter: 0.2,
  /** If the server asks to wait longer than this, don't retry: tell the visitor instead. */
  maxRetryAfterSeconds: 5,
} as const;
