/** One turn of the conversation, in the shape the API accepts. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ChatMode = 'demo' | 'live';

/**
 * What `ChatStreamService.ask()` emits, in order: one `start` per successful
 * response, any number of `delta`, one `done`, then the Observable completes.
 */
export type ChatStreamEvent =
  /** The server accepted the question. `mode` comes from the X-Chat-Mode header. */
  | { type: 'start'; mode: ChatMode | null }
  /** A piece of the answer, to append to the previous ones. */
  | { type: 'delta'; text: string }
  /** The answer is complete; `truncated` means it hit the length cap. */
  | { type: 'done'; truncated: boolean };

/**
 * - `network`: no usable response, or the connection dropped before `done`.
 * - `http`: the server answered with an error status (400, 403, 429, 503…).
 * - `stream`: the server sent an `error` event in the middle of the answer.
 */
export type ChatErrorKind = 'network' | 'http' | 'stream';

export interface ChatStreamErrorInit {
  kind: ChatErrorKind;
  /** Code sent by the API, or 'network_error' | 'stream_interrupted' | 'unknown_error'. */
  code: string;
  message?: string;
  status?: number | null;
  retryAfterSeconds?: number | null;
}

/** The only error type `ask()` may emit. */
export class ChatStreamError extends Error {
  override readonly name = 'ChatStreamError';
  readonly kind: ChatErrorKind;
  readonly code: string;
  /** HTTP status, only for `http` errors. */
  readonly status: number | null;
  /** From the Retry-After header, only for `http` errors that carry it. */
  readonly retryAfterSeconds: number | null;

  constructor(init: ChatStreamErrorInit) {
    super(init.message ?? init.code);
    this.kind = init.kind;
    this.code = init.code;
    this.status = init.status ?? null;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }
}
