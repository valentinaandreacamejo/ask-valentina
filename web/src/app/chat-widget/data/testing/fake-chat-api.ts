import type { Observable, Subscription } from 'rxjs';
import type { ChatStreamEvent } from '../chat-stream.models';

const encoder = new TextEncoder();

/** The exact wire format of the backend (lib/sse.ts). */
export const sse = (event: 'delta' | 'done' | 'error', data: object): string =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

export const delta = (text: string): string => sse('delta', { text });
export const DONE = sse('done', {});

export const bytes = (text: string): Uint8Array => encoder.encode(text);

/** An SSE response whose chunks are sent by hand, so each test decides where the text is cut. */
export class FakeStream {
  private controller!: ReadableStreamDefaultController<Uint8Array>;
  readonly response: Response;

  constructor(headers: Record<string, string> = { 'X-Chat-Mode': 'demo' }) {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.controller = controller;
      },
    });
    this.response = new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', ...headers },
    });
  }

  send(...chunks: (string | Uint8Array)[]): this {
    for (const chunk of chunks) {
      this.controller.enqueue(typeof chunk === 'string' ? bytes(chunk) : chunk);
    }
    return this;
  }

  /** The server closes the connection normally. */
  close(): this {
    this.controller.close();
    return this;
  }

  /** The connection breaks, or is aborted. */
  fail(error: unknown = new TypeError('network error')): this {
    this.controller.error(error);
    return this;
  }
}

/** A complete answer in a single chunk. */
export const answer = (text: string): FakeStream =>
  new FakeStream().send(delta(text) + DONE).close();

export function httpError(
  status: number,
  code: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { error: { code, message: `Message for ${code}` } },
    { status, headers: { 'X-Chat-Mode': 'demo', ...headers } },
  );
}

/** What one fetch call does: answer, or fail like a browser without a connection. */
export type Reply = FakeStream | Response | 'offline';

/**
 * Replaces `fetch`. Replies are used in order and the last one repeats.
 * Like the real one, it rejects and breaks the stream when the signal aborts.
 */
export class FakeFetch {
  readonly calls: { url: string; init: RequestInit }[] = [];

  constructor(private readonly replies: readonly Reply[]) {}

  readonly fetch = (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const reply = this.replies[Math.min(this.calls.length, this.replies.length - 1)]!;
    this.calls.push({ url: String(input), init });

    return new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        const error = new DOMException('The operation was aborted.', 'AbortError');
        reject(error);
        if (reply instanceof FakeStream) reply.fail(error);
      });
      if (reply === 'offline') reject(new TypeError('Failed to fetch'));
      else resolve(reply instanceof FakeStream ? reply.response : reply.clone());
    });
  };
}

/** Subscribes and records everything the Observable does. */
export class Recorder {
  readonly events: ChatStreamEvent[] = [];
  error: unknown = null;
  completed = false;
  readonly subscription: Subscription;

  constructor(source: Observable<ChatStreamEvent>) {
    this.subscription = source.subscribe({
      next: (event) => this.events.push(event),
      error: (error: unknown) => (this.error = error),
      complete: () => (this.completed = true),
    });
  }

  /** The answer as the visitor would read it. */
  get text(): string {
    return this.events.map((event) => (event.type === 'delta' ? event.text : '')).join('');
  }

  get types(): string[] {
    return this.events.map((event) => event.type);
  }
}
