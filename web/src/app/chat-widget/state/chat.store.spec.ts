import { TestBed } from '@angular/core/testing';
import { ChatStreamError } from '../data/chat-stream.models';
import { ChatStreamService } from '../data/chat-stream.service';
import { FakeChatStream } from '../testing/fake-chat-stream';
import { ChatStore } from './chat.store';

const rateLimited = () =>
  new ChatStreamError({ kind: 'http', status: 429, code: 'rate_limited', retryAfterSeconds: 60 });
const offline = () => new ChatStreamError({ kind: 'network', code: 'network_error' });

describe('ChatStore', () => {
  function setup() {
    const api = new FakeChatStream();
    TestBed.configureTestingModule({
      providers: [ChatStore, { provide: ChatStreamService, useValue: api }],
    });
    return { api, store: TestBed.inject(ChatStore) };
  }

  it('starts empty, with an unknown mode', () => {
    const { store } = setup();
    expect(store.exchanges()).toEqual([]);
    expect(store.busy()).toBe(false);
    expect(store.mode()).toBeNull();
  });

  it('goes from waiting to streaming to done, joining the pieces', () => {
    const { api, store } = setup();
    store.ask('  Ciao ');
    expect(store.last()).toMatchObject({ question: 'Ciao', answer: '', status: 'waiting' });
    expect(store.busy()).toBe(true);

    const { events } = api.requests[0]!;
    events.next({ type: 'start', mode: 'demo' });
    expect(store.mode()).toBe('demo');
    events.next({ type: 'delta', text: 'Uno ' });
    events.next({ type: 'delta', text: 'due' });
    expect(store.last()).toMatchObject({ answer: 'Uno due', status: 'streaming' });

    events.next({ type: 'done', truncated: false });
    expect(store.last()?.status).toBe('done');
    expect(store.busy()).toBe(false);
  });

  it('ignores an empty question', () => {
    const { api, store } = setup();
    store.ask('   ');
    expect(api.requests).toHaveLength(0);
    expect(store.exchanges()).toEqual([]);
  });

  it('sends the previous exchanges with a new question', () => {
    const { api, store } = setup();
    store.ask('Q1');
    api.answer(0, 'A1');
    store.ask('Q2');
    expect(api.requests[1]?.messages.map((m) => m.content)).toEqual(['Q1', 'A1', 'Q2']);
  });

  it('cancels the current answer when a new question arrives', () => {
    const { api, store } = setup();
    store.ask('Q1');
    api.requests[0]!.events.next({ type: 'delta', text: 'Half' });
    store.ask('Q2');

    expect(api.requests[0]?.cancelled).toBe(true);
    expect(store.exchanges().map((e) => e.status)).toEqual(['stopped', 'waiting']);
    expect(api.requests[1]?.messages.map((m) => m.content)).toEqual(['Q2']);

    api.answer(1, 'A2');
    expect(store.exchanges().map((e) => e.answer)).toEqual(['Half', 'A2']);
  });

  it('stop cancels the request and keeps the partial text', () => {
    const { api, store } = setup();
    store.ask('Q1');
    api.requests[0]!.events.next({ type: 'delta', text: 'Half' });
    store.stop();
    expect(api.requests[0]?.cancelled).toBe(true);
    expect(store.last()).toMatchObject({ answer: 'Half', status: 'stopped' });
    expect(store.busy()).toBe(false);
  });

  it('stop does nothing to a finished answer', () => {
    const { api, store } = setup();
    store.ask('Q1');
    api.answer(0, 'A1');
    store.stop();
    expect(store.last()?.status).toBe('done');
  });

  it('keeps working after an error', () => {
    const { api, store } = setup();
    store.ask('Q1');
    api.requests[0]!.events.error(rateLimited());
    expect(store.error()?.status).toBe(429);
    expect(store.last()?.status).toBe('failed');

    store.ask('Q2');
    expect(store.error()).toBeNull();
    api.answer(1, 'A2');
    expect(store.last()).toMatchObject({ answer: 'A2', status: 'done' });
  });

  it('retry asks the failed question again without duplicating it', () => {
    const { api, store } = setup();
    store.ask('Q1');
    api.requests[0]!.events.error(offline());
    expect(store.canRetry()).toBe(true);
    store.retry();
    api.answer(1, 'A1');
    expect(store.exchanges()).toHaveLength(1);
    expect(store.last()).toMatchObject({ question: 'Q1', answer: 'A1', status: 'done' });
  });

  it.each([
    ['a network error', offline(), true],
    ['a 503', new ChatStreamError({ kind: 'http', status: 503, code: 'upstream_busy' }), true],
    ['a broken answer', new ChatStreamError({ kind: 'stream', code: 'upstream_error' }), true],
    ['a refusal', new ChatStreamError({ kind: 'stream', code: 'refusal' }), false],
    ['a 429', rateLimited(), false],
    ['a 400', new ChatStreamError({ kind: 'http', status: 400, code: 'invalid_request' }), false],
  ])('after %s, retry available: %s', (_label, error, expected) => {
    const { api, store } = setup();
    store.ask('Q1');
    api.requests[0]!.events.error(error);
    expect(store.canRetry()).toBe(expected);
  });

  it('aborts the request when the widget is destroyed', () => {
    const { api, store } = setup();
    store.ask('Q1');
    TestBed.resetTestingModule();
    expect(api.requests[0]?.cancelled).toBe(true);
  });
});
