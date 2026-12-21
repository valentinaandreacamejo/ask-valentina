/**
 * CORS with an exact allowlist (no wildcards, no regex).
 *
 * CORS only restrains browsers: curl or a script can send any Origin header.
 * Requests without an allowed Origin are rejected anyway, which filters out
 * lazy bots, but the real protection is the rate limit plus the spend cap.
 */
export function isAllowedOrigin(origin: string | null, allowedOrigins: readonly string[]): origin is string {
  return origin !== null && allowedOrigins.includes(origin);
}

/** Headers for an actual (non-preflight) response to an allowed origin. */
export function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    // Without this, cross-origin JavaScript cannot read these response headers.
    'Access-Control-Expose-Headers': 'Retry-After, X-Chat-Mode',
    Vary: 'Origin',
  };
}

/** Headers for the answer to a preflight (OPTIONS) request from an allowed origin. */
export function preflightHeaders(origin: string): Record<string, string> {
  return {
    ...corsHeaders(origin),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
  };
}
