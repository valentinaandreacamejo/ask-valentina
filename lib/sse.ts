/**
 * The small, stable contract between this API and the frontend.
 * Only answer text reaches the browser: never thinking blocks or raw API events.
 *
 *   event: delta  data: {"text":"..."}                     a piece of the answer
 *   event: done   data: {} | {"truncated":true}            the answer is complete
 *   event: error  data: {"code":"...","message":"..."}     the answer failed mid-stream
 */
export type SseEvent =
  | { event: 'delta'; data: { text: string } }
  | { event: 'done'; data: { truncated?: true } }
  | { event: 'error'; data: { code: StreamErrorCode; message: string } };

export type StreamErrorCode = 'refusal' | 'upstream_error';

const encoder = new TextEncoder();

/** JSON.stringify escapes newlines, so each event is always a single `data:` line. */
export function formatSse({ event, data }: SseEvent): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function encodeSse(event: SseEvent): Uint8Array {
  return encoder.encode(formatSse(event));
}

export const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  // no-transform stops proxies from compressing or buffering the stream.
  'Cache-Control': 'no-cache, no-transform',
  'X-Accel-Buffering': 'no',
} as const;
