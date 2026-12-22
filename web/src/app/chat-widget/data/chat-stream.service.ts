import { Service, inject } from '@angular/core';
import { Observable, defer, retry, tap, throwError, timer } from 'rxjs';
import { CHAT_API_URL, CHAT_RETRY } from './chat-stream.config';
import {
  ChatStreamError,
  type ChatMessage,
  type ChatMode,
  type ChatStreamEvent,
} from './chat-stream.models';
import { SseParser, type SseMessage } from './sse-parser';

/**
 * Sends a conversation to POST /api/chat and streams the answer.
 *
 * Contract of `ask()`:
 * - cold: nothing is sent until someone subscribes, and each subscription is a new request;
 * - emits `start`, then `delta`s, then `done`, then completes;
 * - fails only with `ChatStreamError`;
 * - unsubscribing aborts the request (or the wait before a retry) and emits nothing more;
 * - retries, following CHAT_RETRY, only network errors and 503, and only before the first `delta`.
 */
@Service()
export class ChatStreamService {
  private readonly url = inject(CHAT_API_URL);

  ask(messages: readonly ChatMessage[]): Observable<ChatStreamEvent> {
    // `defer` gives every subscription its own `hasText`.
    return defer(() => {
      let hasText = false;
      return this.request(messages).pipe(
        tap((event) => {
          if (event.type === 'delta') hasText = true;
        }),
        retry({
          count: CHAT_RETRY.maxRetries,
          // After some text, a new attempt would show the beginning of the answer twice.
          delay: (error: ChatStreamError, attempt) =>
            !hasText && isRetryable(error)
              ? timer(retryDelayMs(error, attempt))
              : throwError(() => error),
        }),
      );
    });
  }

  /** A single attempt. */
  private request(messages: readonly ChatMessage[]): Observable<ChatStreamEvent> {
    return new Observable<ChatStreamEvent>((subscriber) => {
      const abort = new AbortController();

      this.readAnswer(messages, abort.signal, (event) => subscriber.next(event)).then(
        () => subscriber.complete(),
        // After an unsubscribe the subscriber is closed, so the AbortError goes nowhere.
        (error: unknown) => subscriber.error(toChatStreamError(error)),
      );

      return () => abort.abort();
    });
  }

  /** Resolves when the answer is complete, rejects if anything goes wrong before. */
  private async readAnswer(
    messages: readonly ChatMessage[],
    signal: AbortSignal,
    emit: (event: ChatStreamEvent) => void,
  ): Promise<void> {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal,
    });
    // fetch rejects only when there is no response: a 400 or a 503 arrives here.
    if (!response.ok) throw await httpError(response);

    emit({ type: 'start', mode: readMode(response) });

    const reader = response.body?.getReader();
    const parser = new SseParser();
    for (let read = await reader?.read(); read && !read.done; read = await reader?.read()) {
      for (const message of parser.push(read.value)) {
        const event = toChatEvent(message);
        if (event) emit(event);
        if (event?.type === 'done') return;
      }
    }
    // The connection closed normally, but the answer never said it was complete.
    throw new ChatStreamError({ kind: 'network', code: 'stream_interrupted' });
  }
}

/* ---------- Retry ---------- */

function isRetryable(error: ChatStreamError): boolean {
  const temporary = error.kind === 'network' || error.status === 503;
  return temporary && (error.retryAfterSeconds ?? 0) <= CHAT_RETRY.maxRetryAfterSeconds;
}

function retryDelayMs(error: ChatStreamError, attempt: number): number {
  const backoff = CHAT_RETRY.baseDelayMs * 2 ** (attempt - 1);
  // The random part keeps many browsers from retrying at the same instant.
  const jitter = 1 + CHAT_RETRY.jitter * (Math.random() * 2 - 1);
  return Math.max(backoff * jitter, (error.retryAfterSeconds ?? 0) * 1_000);
}

/* ---------- From the wire to the app's types ---------- */

function readMode(response: Response): ChatMode | null {
  const mode = response.headers.get('X-Chat-Mode');
  return mode === 'demo' || mode === 'live' ? mode : null;
}

function toChatEvent({ event, data }: SseMessage): ChatStreamEvent | null {
  const payload = data as { text?: string; truncated?: boolean; code?: string; message?: string };
  switch (event) {
    case 'delta':
      return { type: 'delta', text: payload.text ?? '' };
    case 'done':
      return { type: 'done', truncated: payload.truncated === true };
    case 'error':
      throw new ChatStreamError({
        kind: 'stream',
        code: payload.code ?? 'unknown_error',
        message: payload.message,
      });
    default:
      return null; // An event added to the API later: ignore it.
  }
}

async function httpError(response: Response): Promise<ChatStreamError> {
  // The platform in front of the API can answer with an HTML page.
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  const retryAfter = Number.parseInt(response.headers.get('Retry-After') ?? '', 10);

  return new ChatStreamError({
    kind: 'http',
    status: response.status,
    code: body?.error?.code ?? 'unknown_error',
    message: body?.error?.message,
    retryAfterSeconds: Number.isNaN(retryAfter) ? null : retryAfter,
  });
}

function toChatStreamError(error: unknown): ChatStreamError {
  return error instanceof ChatStreamError
    ? error
    : new ChatStreamError({ kind: 'network', code: 'network_error' });
}
