import {
  APIConnectionError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  PermissionDeniedError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import type { RawMessageStreamEvent as MessageStreamEvent, MessageStreamParams, StopReason } from '@anthropic-ai/sdk/resources';
import type { ChatMode } from './chat-mode.js';
import { MAX_OUTPUT_TOKENS, MODEL } from './config.js';
import { corsHeaders, isAllowedOrigin, preflightHeaders } from './cors.js';
import { getClientIp, type RateLimiter } from './rate-limit.js';
import { encodeSse, SSE_HEADERS } from './sse.js';
import { parseChatBody, type ChatMessage } from './validate.js';

/** What the handler reads from a stream: SDK stream events, and a way to stop it. */
export interface ChatStream extends AsyncIterable<MessageStreamEvent> {
  abort(): void;
}

/**
 * The only part of a client the handler depends on: `messages.stream()`.
 * The real Anthropic client satisfies it as is; so do the demo client and
 * the fakes used in tests.
 */
export interface ChatClient {
  messages: {
    stream(params: MessageStreamParams, options?: { signal?: AbortSignal }): ChatStream;
  };
}

/**
 * Structured log line. By design it never contains the API key, request
 * headers or what visitors wrote: only status, timing and token counts.
 */
export type LogFn = (entry: Record<string, unknown>) => void;

export interface ChatHandlerDeps {
  /** Sent on every response as X-Chat-Mode, and written to every log line. */
  mode: ChatMode;
  rateLimiter: RateLimiter;
  allowedOrigins: readonly string[];
  systemPrompt: string;
  /** Returns null when the API key is not configured. */
  getClient: () => ChatClient | null;
  log?: LogFn;
}

type ErrorCode =
  | 'method_not_allowed'
  | 'forbidden_origin'
  | 'rate_limited'
  | 'unsupported_media_type'
  | 'invalid_json'
  | 'invalid_request'
  | 'payload_too_large'
  | 'upstream_busy'
  | 'upstream_unavailable'
  | 'server_misconfigured'
  | 'internal_error';

function jsonError(
  status: number,
  code: ErrorCode,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json({ error: { code, message } }, { status, headers });
}

const defaultLog: LogFn = (entry) => console.log(JSON.stringify({ route: '/api/chat', ...entry }));

/** Builds the fetch handler. Dependencies are injected so tests never touch the network. */
export function createChatHandler(deps: ChatHandlerDeps): (request: Request) => Promise<Response> {
  const baseLog = deps.log ?? defaultLog;
  const log: LogFn = (entry) => baseLog({ mode: deps.mode, ...entry });

  return async function handleChat(request: Request): Promise<Response> {
    const response = await route(request);
    // On every response, errors and preflights included, so the frontend can
    // always tell demo answers from real ones.
    response.headers.set('X-Chat-Mode', deps.mode);
    return response;
  };

  async function route(request: Request): Promise<Response> {
    const startedAt = Date.now();
    const origin = request.headers.get('origin');

    // 1. CORS: exact allowlist. Unknown origins get no CORS headers at all.
    if (!isAllowedOrigin(origin, deps.allowedOrigins)) {
      return jsonError(403, 'forbidden_origin', 'Origin not allowed.');
    }
    const cors = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: preflightHeaders(origin) });
    }
    if (request.method !== 'POST') {
      return jsonError(405, 'method_not_allowed', 'Use POST.', { ...cors, Allow: 'POST, OPTIONS' });
    }

    // 2. Rate limit, before any expensive work. Invalid requests count too,
    //    so probing the validator is not free.
    const rate = await deps.rateLimiter.check(getClientIp(request));
    if (!rate.allowed) {
      log({ status: 429, ms: Date.now() - startedAt });
      return jsonError(429, 'rate_limited', 'Too many requests. Try again later.', {
        ...cors,
        'Retry-After': String(rate.retryAfterSeconds),
      });
    }

    // 3. Input validation.
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('application/json')) {
      return jsonError(415, 'unsupported_media_type', 'Content-Type must be application/json.', cors);
    }
    const parsed = parseChatBody(await request.text());
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.code, parsed.error, cors);
    }

    const client = deps.getClient();
    if (!client) {
      log({ status: 500, error: 'ANTHROPIC_API_KEY is not set' });
      return jsonError(500, 'server_misconfigured', 'The assistant is not available right now.', cors);
    }

    // 4. Call Claude and relay the answer as SSE.
    return streamAnswer({ client, messages: parsed.messages, deps, cors, request, log, startedAt });
  }
}

interface StreamArgs {
  client: ChatClient;
  messages: ChatMessage[];
  deps: ChatHandlerDeps;
  cors: Record<string, string>;
  request: Request;
  log: LogFn;
  startedAt: number;
}

async function streamAnswer({ client, messages, deps, cors, request, log, startedAt }: StreamArgs): Promise<Response> {
  const stream = client.messages.stream(
    {
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      // Short chat answers: low effort keeps latency and cost down.
      output_config: { effort: 'low' },
      // Same bytes on every request, so the prefix is cached.
      system: [{ type: 'text', text: deps.systemPrompt, cache_control: { type: 'ephemeral' } }],
      messages,
    },
    // If the visitor goes away, stop generating (and paying for) tokens.
    { signal: request.signal },
  );
  const events = stream[Symbol.asyncIterator]();

  // Wait for the first event before answering. Auth, rate-limit and overload
  // errors surface here, so they become real HTTP status codes instead of an
  // SSE error after a misleading 200.
  let first: IteratorResult<MessageStreamEvent>;
  try {
    first = await events.next();
  } catch (error) {
    return upstreamErrorResponse(error, cors, log, startedAt);
  }

  const usage = { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
  let stopReason: StopReason | null = null;

  const handleEvent = (event: MessageStreamEvent, controller: ReadableStreamDefaultController<Uint8Array>) => {
    switch (event.type) {
      case 'message_start':
        usage.inputTokens = event.message.usage.input_tokens ?? 0;
        usage.cacheReadTokens = event.message.usage.cache_read_input_tokens ?? 0;
        break;
      case 'content_block_delta':
        // Only answer text is forwarded: thinking deltas stay on the server.
        if (event.delta.type === 'text_delta' && event.delta.text) {
          controller.enqueue(encodeSse({ event: 'delta', data: { text: event.delta.text } }));
        }
        break;
      case 'message_delta':
        stopReason = event.delta.stop_reason ?? stopReason;
        usage.outputTokens = event.usage.output_tokens;
        break;
    }
  };

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let status = 'ok';
      try {
        if (!first.done) handleEvent(first.value, controller);
        for (let next = await events.next(); !next.done; next = await events.next()) {
          handleEvent(next.value, controller);
        }

        // Classifier refusals arrive as a normal end of stream, not as an exception.
        if (stopReason === 'refusal') {
          status = 'refusal';
          controller.enqueue(
            encodeSse({
              event: 'error',
              data: { code: 'refusal', message: "I can't help with that. Ask me about Valentina's work instead." },
            }),
          );
        } else {
          controller.enqueue(encodeSse({ event: 'done', data: stopReason === 'max_tokens' ? { truncated: true } : {} }));
        }
      } catch (error) {
        if (error instanceof APIUserAbortError) {
          status = 'client_aborted';
        } else {
          status = 'stream_error';
          logUpstreamError(error, log);
          controller.enqueue(
            encodeSse({
              event: 'error',
              data: { code: 'upstream_error', message: 'The answer was interrupted. Please try again.' },
            }),
          );
        }
      } finally {
        log({ status: 200, stream: status, stopReason, ms: Date.now() - startedAt, ...usage });
        try {
          controller.close();
        } catch {
          // Already closed or cancelled by the client.
        }
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(body, { status: 200, headers: { ...cors, ...SSE_HEADERS } });
}

function logUpstreamError(error: unknown, log: LogFn): void {
  if (error instanceof APIError) {
    // status and request id are enough to investigate in the Console; no message bodies.
    log({ upstreamError: error.constructor.name, upstreamStatus: error.status, requestId: error.requestID });
  } else {
    log({ upstreamError: error instanceof Error ? error.name : 'unknown' });
  }
}

/** Most specific first: each kind of failure maps to a different status for the frontend. */
function upstreamErrorResponse(
  error: unknown,
  cors: Record<string, string>,
  log: LogFn,
  startedAt: number,
): Response {
  logUpstreamError(error, log);
  const ms = Date.now() - startedAt;

  if (error instanceof APIUserAbortError) {
    log({ status: 499, ms });
    return new Response(null, { status: 499, headers: cors });
  }
  if (error instanceof APIConnectionError) {
    log({ status: 504, ms });
    return jsonError(504, 'upstream_unavailable', 'The assistant is not reachable right now. Try again shortly.', cors);
  }
  if (error instanceof RateLimitError) {
    log({ status: 503, ms });
    return jsonError(503, 'upstream_busy', 'The assistant is busy. Try again in a minute.', { ...cors, 'Retry-After': '60' });
  }
  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    log({ status: 500, ms });
    return jsonError(500, 'server_misconfigured', 'The assistant is not available right now.', cors);
  }
  if (error instanceof APIError) {
    // Overloaded (529), 5xx, or a 400 caused by a bug on our side.
    log({ status: 502, ms });
    return jsonError(502, 'upstream_unavailable', 'The assistant is not available right now. Try again shortly.', cors);
  }
  log({ status: 500, ms });
  return jsonError(500, 'internal_error', 'Something went wrong.', cors);
}
