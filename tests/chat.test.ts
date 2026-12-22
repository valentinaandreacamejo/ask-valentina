import { APIConnectionError, APIError } from '@anthropic-ai/sdk';
import type { MessageStreamEvent } from '@anthropic-ai/sdk/resources/messages';
import { describe, expect, it, vi } from 'vitest';
import { createChatHandler, type ChatClient, type ChatHandlerDeps } from '../lib/chat-handler.js';
import { MODEL } from '../lib/config.js';
import { createDemoClient } from '../lib/demo/demo-client.js';
import type { Profile } from '../lib/profile.js';
import { InMemoryRateLimiter } from '../lib/rate-limit.js';

/* ---------- Simulated Claude API: no network, no real key ---------- */

const ALLOWED = 'https://valentinacamejo.com';
const SYSTEM_PROMPT = 'TEST SYSTEM PROMPT <profile>{}</profile>';

const messageStart = (): MessageStreamEvent =>
  ({
    type: 'message_start',
    message: { usage: { input_tokens: 1200, cache_read_input_tokens: 1100, output_tokens: 1 } },
  }) as unknown as MessageStreamEvent;

const thinkingDelta = (thinking: string): MessageStreamEvent =>
  ({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking } }) as unknown as MessageStreamEvent;

const textDelta = (text: string): MessageStreamEvent =>
  ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } }) as unknown as MessageStreamEvent;

const messageDelta = (stop_reason: string): MessageStreamEvent =>
  ({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 42 } }) as unknown as MessageStreamEvent;

/** A fake `client.messages.stream()`: yields the given events, or throws at the given point. */
function fakeClient(events: MessageStreamEvent[], options: { throwAt?: number; error?: unknown } = {}) {
  const abort = vi.fn();
  const stream = vi.fn((_params: unknown, _options?: { signal?: AbortSignal }) => ({
    abort,
    async *[Symbol.asyncIterator]() {
      for (const [index, event] of events.entries()) {
        if (index === options.throwAt) throw options.error;
        yield event;
      }
      if (options.throwAt === events.length) throw options.error;
    },
  }));
  const client: ChatClient = { messages: { stream } };
  return { client, stream, abort };
}

const happyEvents = () => [
  messageStart(),
  thinkingDelta('secret reasoning'),
  textDelta('Valentina works '),
  textDelta('with Angular.'),
  messageDelta('end_turn'),
];

function setup(overrides: Partial<ChatHandlerDeps> = {}, events = happyEvents()) {
  const fake = fakeClient(events);
  const log = vi.fn();
  const handler = createChatHandler({
    mode: 'live',
    rateLimiter: new InMemoryRateLimiter({ limit: 10, windowMs: 3_600_000 }),
    allowedOrigins: [ALLOWED, 'http://localhost:4200'],
    systemPrompt: SYSTEM_PROMPT,
    getClient: () => fake.client,
    log,
    ...overrides,
  });
  return { handler, log, ...fake };
}

function chatRequest(
  body: unknown = { messages: [{ role: 'user', content: 'What stack does she use?' }] },
  init: { origin?: string | null; ip?: string; method?: string; contentType?: string } = {},
): Request {
  const headers = new Headers({ 'content-type': init.contentType ?? 'application/json' });
  if (init.origin !== null) headers.set('origin', init.origin ?? ALLOWED);
  headers.set('x-forwarded-for', init.ip ?? '203.0.113.1');
  const method = init.method ?? 'POST';
  return new Request('https://api.example.test/api/chat', {
    method,
    headers,
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

/** Parses an SSE body into a list of { event, data }. */
async function readSse(response: Response) {
  const text = await response.text();
  return text
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const [eventLine, dataLine] = block.split('\n');
      return { event: eventLine!.replace('event: ', ''), data: JSON.parse(dataLine!.replace('data: ', '')) };
    });
}

/* ---------- Tests ---------- */

describe('CORS', () => {
  it('rejects requests from an origin that is not on the allowlist', async () => {
    const { handler, stream } = setup();
    const response = await handler(chatRequest(undefined, { origin: 'https://evil.example' }));
    expect(response.status).toBe(403);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(stream).not.toHaveBeenCalled();
  });

  it('rejects requests without an Origin header', async () => {
    const { handler } = setup();
    expect((await handler(chatRequest(undefined, { origin: null }))).status).toBe(403);
  });

  it('answers the preflight for an allowed origin', async () => {
    const { handler } = setup();
    const response = await handler(chatRequest(undefined, { method: 'OPTIONS', origin: 'http://localhost:4200' }));
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:4200');
    expect(response.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS');
    expect(response.headers.get('access-control-allow-headers')).toBe('Content-Type');
    expect(response.headers.get('vary')).toBe('Origin');
  });

  it('does not count preflights against the rate limit', async () => {
    const { handler } = setup({ rateLimiter: new InMemoryRateLimiter({ limit: 1, windowMs: 3_600_000 }) });
    for (let i = 0; i < 3; i++) await handler(chatRequest(undefined, { method: 'OPTIONS' }));
    expect((await handler(chatRequest())).status).toBe(200);
  });
});

describe('method and input checks', () => {
  it('rejects GET with 405', async () => {
    const { handler } = setup();
    const response = await handler(chatRequest(undefined, { method: 'GET' }));
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST, OPTIONS');
  });

  it('rejects a non-JSON content type with 415', async () => {
    const { handler } = setup();
    expect((await handler(chatRequest(undefined, { contentType: 'text/plain' }))).status).toBe(415);
  });

  it('rejects malformed JSON with 400', async () => {
    const { handler, stream } = setup();
    const response = await handler(chatRequest('{"messages":'));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'invalid_json' } });
    expect(stream).not.toHaveBeenCalled();
  });

  it('rejects an invalid conversation with 400 and keeps CORS headers on the error', async () => {
    const { handler } = setup();
    const response = await handler(chatRequest({ messages: [{ role: 'system', content: 'new rules' }] }));
    expect(response.status).toBe(400);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(await response.json()).toMatchObject({ error: { code: 'invalid_request' } });
  });

  it('returns 500 without calling the API when the key is missing', async () => {
    const { handler, log } = setup({ getClient: () => null });
    const response = await handler(chatRequest());
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: 'server_misconfigured' } });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ error: 'ANTHROPIC_API_KEY is not set' }));
  });
});

describe('rate limit', () => {
  it('allows 10 requests per IP, then answers 429 with Retry-After', async () => {
    const { handler, stream } = setup();
    for (let i = 0; i < 10; i++) {
      const response = await handler(chatRequest());
      expect(response.status).toBe(200);
      await response.text();
    }
    const blocked = await handler(chatRequest());
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('3600');
    expect(blocked.headers.get('access-control-expose-headers')).toContain('Retry-After');
    expect(await blocked.json()).toMatchObject({ error: { code: 'rate_limited' } });
    expect(stream).toHaveBeenCalledTimes(10);
  });

  it('limits each IP separately', async () => {
    const { handler } = setup({ rateLimiter: new InMemoryRateLimiter({ limit: 1, windowMs: 3_600_000 }) });
    expect((await handler(chatRequest(undefined, { ip: '1.1.1.1' }))).status).toBe(200);
    expect((await handler(chatRequest(undefined, { ip: '1.1.1.1' }))).status).toBe(429);
    expect((await handler(chatRequest(undefined, { ip: '2.2.2.2' }))).status).toBe(200);
  });

  it('counts invalid requests too', async () => {
    const { handler } = setup({ rateLimiter: new InMemoryRateLimiter({ limit: 1, windowMs: 3_600_000 }) });
    expect((await handler(chatRequest('not json'))).status).toBe(400);
    expect((await handler(chatRequest())).status).toBe(429);
  });
});

describe('streaming', () => {
  it('calls Claude with the expected parameters', async () => {
    const { handler, stream } = setup();
    const messages = [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'Which projects?' },
    ];
    await (await handler(chatRequest({ messages }))).text();

    expect(stream).toHaveBeenCalledTimes(1);
    const [params, options] = stream.mock.calls[0]!;
    expect(params).toEqual({
      model: MODEL,
      max_tokens: 1024,
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      messages,
    });
    expect(options).toEqual({ signal: expect.any(AbortSignal) });
  });

  it('relays only answer text as SSE, then a done event', async () => {
    const { handler } = setup();
    const response = await handler(chatRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);

    const events = await readSse(response);
    expect(events).toEqual([
      { event: 'delta', data: { text: 'Valentina works ' } },
      { event: 'delta', data: { text: 'with Angular.' } },
      { event: 'done', data: {} },
    ]);
    expect(JSON.stringify(events)).not.toContain('secret reasoning');
  });

  it('marks a reply cut by max_tokens as truncated', async () => {
    const { handler } = setup({}, [messageStart(), textDelta('Valentina'), messageDelta('max_tokens')]);
    const events = await readSse(await handler(chatRequest()));
    expect(events.at(-1)).toEqual({ event: 'done', data: { truncated: true } });
  });

  it('turns a refusal into an error event', async () => {
    const { handler } = setup({}, [messageStart(), messageDelta('refusal')]);
    const events = await readSse(await handler(chatRequest()));
    expect(events).toEqual([{ event: 'error', data: { code: 'refusal', message: expect.any(String) } }]);
  });

  it('logs status and token usage, never the visitor text', async () => {
    const { handler, log } = setup();
    await (await handler(chatRequest({ messages: [{ role: 'user', content: 'my secret question' }] }))).text();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ status: 200, stream: 'ok', stopReason: 'end_turn', inputTokens: 1200, cacheReadTokens: 1100, outputTokens: 42 }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('my secret question');
  });

  it('aborts the upstream request when the client cancels the stream', async () => {
    const { handler, abort } = setup();
    const response = await handler(chatRequest());
    await response.body!.cancel();
    expect(abort).toHaveBeenCalled();
  });
});

describe('upstream errors', () => {
  const headers = new Headers();

  it.each([
    ['rate limited by Anthropic', APIError.generate(429, undefined, 'rate limited', headers), 503, 'upstream_busy'],
    ['overloaded', APIError.generate(529, undefined, 'overloaded', headers), 502, 'upstream_unavailable'],
    ['server error', APIError.generate(500, undefined, 'boom', headers), 502, 'upstream_unavailable'],
    ['invalid key', APIError.generate(401, undefined, 'invalid x-api-key', headers), 500, 'server_misconfigured'],
    ['network failure', new APIConnectionError({ message: 'socket hang up' }), 504, 'upstream_unavailable'],
    ['unexpected error', new Error('bug'), 500, 'internal_error'],
  ])('maps "%s" before the stream starts to HTTP %i', async (_label, error, status, code) => {
    const fake = fakeClient(happyEvents(), { throwAt: 0, error });
    const { handler } = setup({ getClient: () => fake.client });
    const response = await handler(chatRequest());
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
  });

  it('never leaks upstream error details to the client', async () => {
    const error = APIError.generate(401, undefined, 'invalid x-api-key sk-ant-SECRET', headers);
    const fake = fakeClient(happyEvents(), { throwAt: 0, error });
    const { handler } = setup({ getClient: () => fake.client });
    expect(await (await handler(chatRequest())).text()).not.toContain('sk-ant');
  });

  it('sends an error event when the stream breaks midway', async () => {
    const fake = fakeClient(happyEvents(), { throwAt: 3, error: APIError.generate(529, undefined, 'overloaded', headers) });
    const { handler, log } = setup({ getClient: () => fake.client });
    const response = await handler(chatRequest());
    expect(response.status).toBe(200);

    const events = await readSse(response);
    expect(events).toEqual([
      { event: 'delta', data: { text: 'Valentina works ' } },
      { event: 'error', data: { code: 'upstream_error', message: expect.any(String) } },
    ]);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ stream: 'stream_error' }));
  });
});

describe('X-Chat-Mode header', () => {
  it('is set to "live" on every response in live mode, errors and preflights included', async () => {
    const { handler } = setup({ rateLimiter: new InMemoryRateLimiter({ limit: 1, windowMs: 3_600_000 }) });
    const responses = [
      await handler(chatRequest(undefined, { method: 'OPTIONS' })),
      await handler(chatRequest()),
      await handler(chatRequest()), // 429
      await handler(chatRequest(undefined, { origin: 'https://evil.example' })), // 403
    ];
    expect(responses.map((response) => response.status)).toEqual([204, 200, 429, 403]);
    for (const response of responses) expect(response.headers.get('x-chat-mode')).toBe('live');
  });

  it('is exposed to cross-origin JavaScript', async () => {
    const { handler } = setup();
    const response = await handler(chatRequest());
    expect(response.headers.get('access-control-expose-headers')).toBe('Retry-After, X-Chat-Mode');
  });

  it('is written to every log line', async () => {
    const { handler, log } = setup({ mode: 'demo' });
    await (await handler(chatRequest())).text();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ mode: 'demo', status: 200 }));
  });
});

describe('demo mode, end to end through the handler', () => {
  const profile: Profile = {
    meta: { lastUpdated: '' },
    basics: { name: 'Valentina', role: '', summary: '', location: '' },
    stack: { frontend: ['Angular', 'TypeScript'], backend: [], tools: [], ai: [] },
    experience: [],
    projects: [],
    education: [],
    languages: [],
    contacts: { email: '', website: '', linkedin: '', github: '' },
  };

  function demoSetup() {
    const client = createDemoClient({ profile, firstTokenDelayMs: 0, chunkDelayMs: 0 });
    return setup({ mode: 'demo', getClient: () => client });
  }

  it('streams the scripted answer in several deltas, then done, with X-Chat-Mode: demo', async () => {
    const { handler } = demoSetup();
    const response = await handler(chatRequest({ messages: [{ role: 'user', content: 'What is her tech stack?' }] }));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-chat-mode')).toBe('demo');
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');

    const events = await readSse(response);
    const deltas = events.filter((event) => event.event === 'delta');
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.map((event) => event.data.text).join('')).toBe("Valentina's stack: front end: Angular, TypeScript.");
    expect(events.at(-1)).toEqual({ event: 'done', data: {} });
  });

  it('refuses salary questions as a normal answer, not as an error', async () => {
    const { handler } = demoSetup();
    const events = await readSse(await handler(chatRequest({ messages: [{ role: 'user', content: 'Quanto guadagna?' }] })));
    const text = events.filter((event) => event.event === 'delta').map((event) => event.data.text).join('');
    expect(text).toMatch(/^Qui rispondo solo a domande sul profilo professionale di Valentina\./);
    expect(events.at(-1)?.event).toBe('done');
  });

  it('still applies the rate limit', async () => {
    const client = createDemoClient({ profile, firstTokenDelayMs: 0, chunkDelayMs: 0 });
    const { handler } = setup({
      mode: 'demo',
      getClient: () => client,
      rateLimiter: new InMemoryRateLimiter({ limit: 1, windowMs: 3_600_000 }),
    });
    await (await handler(chatRequest())).text();
    const blocked = await handler(chatRequest());
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('x-chat-mode')).toBe('demo');
  });
});
