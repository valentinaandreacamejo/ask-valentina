import { TestBed } from '@angular/core/testing';
import { CHAT_API_URL } from './chat-stream.config';
import { ChatStreamError, type ChatMessage } from './chat-stream.models';
import { ChatStreamService } from './chat-stream.service';
import {
  DONE,
  FakeFetch,
  FakeStream,
  Recorder,
  answer,
  bytes,
  delta,
  httpError,
  sse,
  type Reply,
} from './testing/fake-chat-api';

const API_URL = 'https://api.example.com/api/chat';
const QUESTION: ChatMessage[] = [{ role: 'user', content: 'Che formazione ha?' }];

/** Prepares the service with the given server replies, without subscribing yet. */
function setup(...replies: Reply[]) {
  const api = new FakeFetch(replies);
  vi.stubGlobal('fetch', api.fetch);
  TestBed.configureTestingModule({ providers: [{ provide: CHAT_API_URL, useValue: API_URL }] });
  const service = TestBed.inject(ChatStreamService);
  return { api, ask: () => new Recorder(service.ask(QUESTION)) };
}

/** Lets promises and stream reads settle; pass a time to also move the clock forward. */
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** Longer than all the retries together. */
const ALL_RETRIES = 30_000;

// Run one group at a time, e.g.: npm test -- --filter "\(a\)"
describe('ChatStreamService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('(a) an answer in a single chunk', () => {
    it('a1. sends the conversation as a JSON POST to the configured URL', async () => {
      const { api, ask } = setup(answer('Ciao'));
      ask();
      await settle();

      expect(api.calls).toHaveLength(1);
      const { url, init } = api.calls[0]!;
      expect(url).toBe(API_URL);
      expect(init.method).toBe('POST');
      expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
      expect(JSON.parse(String(init.body))).toEqual({ messages: QUESTION });
    });

    it('a2. emits start, delta and done, then completes', async () => {
      const { ask } = setup(answer('Ciao'));
      const result = ask();
      await settle();

      expect(result.error).toBeNull();
      expect(result.events).toEqual([
        { type: 'start', mode: 'demo' },
        { type: 'delta', text: 'Ciao' },
        { type: 'done', truncated: false },
      ]);
      expect(result.completed).toBe(true);
    });

    it('a3. sends nothing until someone subscribes, then one request per subscription', async () => {
      const { api, ask } = setup(answer('Uno'), answer('Due'));
      TestBed.inject(ChatStreamService).ask(QUESTION);
      await settle();
      expect(api.calls).toHaveLength(0);

      const first = ask();
      await settle();
      const second = ask();
      await settle();
      expect(api.calls).toHaveLength(2);
      expect([first.text, second.text]).toEqual(['Uno', 'Due']);
    });

    it('a4. reports a null mode when the header is missing or unknown', async () => {
      const { ask } = setup(
        new FakeStream({}).send(DONE).close(),
        new FakeStream({ 'X-Chat-Mode': 'other' }).send(DONE).close(),
      );
      const missing = ask();
      await settle();
      const unknown = ask();
      await settle();
      expect(missing.events[0]).toEqual({ type: 'start', mode: null });
      expect(unknown.events[0]).toEqual({ type: 'start', mode: null });
    });
  });

  describe('(b) several events', () => {
    it('b1. reads several events from the same chunk, in order', async () => {
      const { ask } = setup(
        new FakeStream().send(delta('Uno ') + delta('due ') + delta('tre') + DONE).close(),
      );
      const result = ask();
      await settle();
      expect(result.types).toEqual(['start', 'delta', 'delta', 'delta', 'done']);
      expect(result.text).toBe('Uno due tre');
    });

    it('b2. emits each piece as soon as it arrives, without waiting for the end', async () => {
      const stream = new FakeStream();
      const { ask } = setup(stream);
      const result = ask();
      await settle();
      expect(result.types).toEqual(['start']);

      stream.send(delta('Uno '));
      await settle();
      expect(result.text).toBe('Uno ');

      stream.send(delta('due'));
      await settle();
      expect(result.text).toBe('Uno due');
      expect(result.completed).toBe(false);

      stream.send(DONE).close();
      await settle();
      expect(result.completed).toBe(true);
    });

    it('b3. keeps line breaks that belong to the answer', async () => {
      const { ask } = setup(answer('Prima riga\n\nevent: done\nSeconda riga'));
      const result = ask();
      await settle();
      expect(result.text).toBe('Prima riga\n\nevent: done\nSeconda riga');
    });

    it('b4. reports a truncated answer', async () => {
      const { ask } = setup(
        new FakeStream().send(delta('Lunga') + sse('done', { truncated: true })).close(),
      );
      const result = ask();
      await settle();
      expect(result.events.at(-1)).toEqual({ type: 'done', truncated: true });
    });
  });

  describe('(c) an event split between two chunks', () => {
    const message = delta('Angular');

    it.each([
      ['inside the JSON', message.indexOf('gular')],
      ['inside the word "event"', 3],
      ['between the event line and the data line', message.indexOf('data:')],
      ['between the two final line breaks', message.length - 1],
    ])('c1. cut %s', async (_where, cut) => {
      const stream = new FakeStream().send(message.slice(0, cut));
      const { ask } = setup(stream);
      const result = ask();
      await settle();
      expect(result.error).toBeNull();
      expect(result.types).toEqual(['start']);

      stream.send(message.slice(cut) + DONE).close();
      await settle();
      expect(result.text).toBe('Angular');
      expect(result.completed).toBe(true);
    });

    it('c2. a chunk with the end of one event and the start of the next', async () => {
      const all = delta('Uno ') + delta('due') + DONE;
      const cut = all.indexOf('due');
      const { ask } = setup(
        new FakeStream().send(all.slice(0, 10), all.slice(10, cut), all.slice(cut)).close(),
      );
      const result = ask();
      await settle();
      expect(result.types).toEqual(['start', 'delta', 'delta', 'done']);
      expect(result.text).toBe('Uno due');
    });
  });

  describe('(d) a character split between two chunks', () => {
    it.each([
      ['è', 'Perché è così'],
      ['ñ', 'Español'],
      ['👩‍💻', 'Ciao 👩‍💻!'],
    ])('d1. cut in the middle of "%s"', async (character, text) => {
      const message = delta(text);
      const all = bytes(message + DONE);
      const cut = bytes(message.slice(0, message.indexOf(character))).length + 1;
      const { ask } = setup(new FakeStream().send(all.slice(0, cut), all.slice(cut)).close());
      const result = ask();
      await settle();
      expect(result.text).toBe(text);
    });

    it('d2. one byte at a time', async () => {
      const all = bytes(delta('Perché ') + delta('così 👩‍💻') + DONE);
      const { ask } = setup(
        new FakeStream().send(...[...all].map((b) => Uint8Array.of(b))).close(),
      );
      const result = ask();
      await settle();
      expect(result.types).toEqual(['start', 'delta', 'delta', 'done']);
      expect(result.text).toBe('Perché così 👩‍💻');
    });
  });

  describe('(e) cancellation', () => {
    it('e1. unsubscribing before the response aborts the request, silently', async () => {
      const { api, ask } = setup(new FakeStream());
      const result = ask();
      result.subscription.unsubscribe();
      await settle(ALL_RETRIES);

      expect(api.calls[0]?.init.signal?.aborted).toBe(true);
      expect(api.calls).toHaveLength(1);
      expect(result).toMatchObject({ events: [], error: null, completed: false });
    });

    it('e2. unsubscribing halfway aborts the request and keeps what had arrived', async () => {
      const { api, ask } = setup(new FakeStream().send(delta('Metà')));
      const result = ask();
      await settle();
      expect(api.calls[0]?.init.signal?.aborted).toBe(false);

      result.subscription.unsubscribe();
      await settle(ALL_RETRIES);
      expect(api.calls[0]?.init.signal?.aborted).toBe(true);
      expect(api.calls).toHaveLength(1);
      expect(result).toMatchObject({ text: 'Metà', error: null, completed: false });
    });

    it('e3. cancelling one question does not touch another', async () => {
      const second = new FakeStream();
      const { api, ask } = setup(new FakeStream(), second);
      const cancelled = ask();
      const kept = ask();
      await settle();
      cancelled.subscription.unsubscribe();
      second.send(delta('Ancora qui') + DONE).close();
      await settle();

      expect(api.calls[0]?.init.signal?.aborted).toBe(true);
      expect(kept.text).toBe('Ancora qui');
      expect(kept.completed).toBe(true);
    });
  });

  // The clock runs past every retry, so these tests stay valid after group (g).
  describe('(f) errors', () => {
    async function failure(...replies: Reply[]) {
      const { ask } = setup(...replies);
      const result = ask();
      await settle(ALL_RETRIES);
      expect(result.error).toBeInstanceOf(ChatStreamError);
      expect(result.completed).toBe(false);
      return { result, error: result.error as ChatStreamError };
    }

    it.each([
      [400, 'invalid_request'],
      [403, 'forbidden_origin'],
      [500, 'internal_error'],
      [503, 'upstream_busy'],
    ])('f1. HTTP %i: status and code from the JSON body, and no start', async (status, code) => {
      const { result, error } = await failure(httpError(status, code));
      expect(error).toMatchObject({ kind: 'http', status, code, retryAfterSeconds: null });
      expect(result.events).toEqual([]);
    });

    it('f2. HTTP 429: also says how long to wait', async () => {
      const { error } = await failure(httpError(429, 'rate_limited', { 'Retry-After': '3592' }));
      expect(error).toMatchObject({ kind: 'http', status: 429, retryAfterSeconds: 3592 });
    });

    it('f3. an error page that is not JSON', async () => {
      const { error } = await failure(new Response('<h1>Bad gateway</h1>', { status: 502 }));
      expect(error).toMatchObject({ kind: 'http', status: 502, code: 'unknown_error' });
    });

    it('f4. no connection', async () => {
      const { error } = await failure('offline');
      expect(error).toMatchObject({ kind: 'network', code: 'network_error', status: null });
    });

    it('f5. an error event in the middle of the answer', async () => {
      const event = sse('error', {
        code: 'upstream_error',
        message: 'The answer was interrupted.',
      });
      const { result, error } = await failure(new FakeStream().send(delta('Metà') + event).close());
      expect(result.text).toBe('Metà');
      expect(error).toMatchObject({
        kind: 'stream',
        code: 'upstream_error',
        message: 'The answer was interrupted.',
      });
    });

    it('f6. the connection breaks in the middle of the answer', async () => {
      const stream = new FakeStream();
      const { ask } = setup(stream);
      const result = ask();
      await settle();
      stream.send(delta('Metà'));
      await settle();
      stream.fail();
      await settle(ALL_RETRIES);
      expect(result.text).toBe('Metà');
      expect(result.error).toBeInstanceOf(ChatStreamError);
      expect(result.error).toMatchObject({ kind: 'network', code: 'network_error' });
    });

    it('f7. the server closes the stream without done', async () => {
      const { result, error } = await failure(new FakeStream().send(delta('Metà')).close());
      expect(result.text).toBe('Metà');
      expect(error).toMatchObject({ kind: 'network', code: 'stream_interrupted' });
    });
  });

  describe('(g) retry', () => {
    it('g1. retries a network error after about 1 second', async () => {
      const { api, ask } = setup('offline', answer('Eccomi'));
      const result = ask();
      await settle(790);
      expect(api.calls).toHaveLength(1);
      await settle(420);
      expect(api.calls).toHaveLength(2);
      expect(result.text).toBe('Eccomi');
      expect(result.error).toBeNull();
      expect(result.completed).toBe(true);
    });

    it('g2. waits about 2 seconds before the second retry, then gives up', async () => {
      const { api, ask } = setup('offline');
      const result = ask();
      await settle(1_210);
      expect(api.calls).toHaveLength(2);
      await settle(380); // at most 1,590 ms after the first retry: still too early
      expect(api.calls).toHaveLength(2);
      await settle(2_030);
      expect(api.calls).toHaveLength(3);

      await settle(ALL_RETRIES);
      expect(api.calls).toHaveLength(3);
      expect(result.error).toMatchObject({ kind: 'network', code: 'network_error' });
    });

    it('g3. does not always wait the same time', async () => {
      const waits = new Set<number>();
      for (let i = 0; i < 10; i++) {
        TestBed.resetTestingModule();
        const { api, ask } = setup('offline', answer('Ok'));
        const startedAt = Date.now();
        ask();
        while (api.calls.length < 2 && Date.now() - startedAt < 2_000) await settle(1);
        expect(api.calls).toHaveLength(2);
        waits.add(Date.now() - startedAt);
      }
      expect(waits.size).toBeGreaterThan(1);
    });

    it('g4. retries a 503', async () => {
      const { api, ask } = setup(httpError(503, 'upstream_busy'), answer('Eccomi'));
      const result = ask();
      await settle(1_210);
      expect(api.calls).toHaveLength(2);
      expect(result.text).toBe('Eccomi');
      expect(result.types).toEqual(['start', 'delta', 'done']);
    });

    it('g5. on a 503 with a short Retry-After, waits at least that long', async () => {
      const { api, ask } = setup(
        httpError(503, 'upstream_busy', { 'Retry-After': '5' }),
        answer('Eccomi'),
      );
      const result = ask();
      await settle(4_990);
      expect(api.calls).toHaveLength(1);
      await settle(1_100);
      expect(api.calls).toHaveLength(2);
      expect(result.text).toBe('Eccomi');
    });

    it('g6. does not retry a 503 that asks to wait more than 5 seconds', async () => {
      const { api, ask } = setup(httpError(503, 'upstream_busy', { 'Retry-After': '60' }));
      const result = ask();
      await settle();
      expect(result.error).toMatchObject({ status: 503, retryAfterSeconds: 60 });
      await settle(120_000);
      expect(api.calls).toHaveLength(1);
    });

    it.each([400, 403, 429, 500, 502, 504])('g7. never retries a %i', async (status) => {
      const { api, ask } = setup(httpError(status, 'some_code'));
      const result = ask();
      await settle();
      expect(result.error).toMatchObject({ kind: 'http', status });
      await settle(ALL_RETRIES);
      expect(api.calls).toHaveLength(1);
    });

    it('g8. never retries after some text has arrived', async () => {
      const { api, ask } = setup(new FakeStream().send(delta('Metà')).close(), answer('Doppia'));
      const result = ask();
      await settle(ALL_RETRIES);
      expect(api.calls).toHaveLength(1);
      expect(result.text).toBe('Metà');
      expect(result.error).toMatchObject({ kind: 'network' });
    });

    it('g9. retries if the stream closes before any text', async () => {
      const { api, ask } = setup(new FakeStream().close(), answer('Eccomi'));
      const result = ask();
      await settle(1_210);
      expect(api.calls).toHaveLength(2);
      expect(result.text).toBe('Eccomi');
      expect(result.completed).toBe(true);
    });

    it('g10. never retries an error event, even before any text', async () => {
      const event = sse('error', { code: 'refusal', message: 'No.' });
      const { api, ask } = setup(new FakeStream().send(event).close(), answer('Doppia'));
      const result = ask();
      await settle(ALL_RETRIES);
      expect(api.calls).toHaveLength(1);
      expect(result.error).toMatchObject({ kind: 'stream', code: 'refusal' });
    });

    it('g11. unsubscribing during the wait cancels the retry', async () => {
      const { api, ask } = setup('offline', answer('Tardi'));
      const result = ask();
      await settle(500);
      expect(api.calls).toHaveLength(1);
      result.subscription.unsubscribe();
      await settle(ALL_RETRIES);
      expect(api.calls).toHaveLength(1);
      expect(result).toMatchObject({ events: [], error: null, completed: false });
    });

    it('g12. every question has its own retries', async () => {
      const { api, ask } = setup('offline');
      ask();
      await settle(ALL_RETRIES);
      expect(api.calls).toHaveLength(3);
      ask();
      await settle(ALL_RETRIES);
      expect(api.calls).toHaveLength(6);
    });
  });
});
