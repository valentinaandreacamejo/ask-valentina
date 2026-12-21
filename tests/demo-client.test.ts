import { APIUserAbortError } from '@anthropic-ai/sdk';
import type { RawMessageStreamEvent } from '@anthropic-ai/sdk/resources';
import { describe, expect, it } from 'vitest';
import type { ChatStream } from '../lib/chat-handler.js';
import { chunkText, createDemoClient } from '../lib/demo/demo-client.js';
import type { Profile } from '../lib/profile.js';

const profile: Profile = {
  meta: { lastUpdated: '' },
  basics: { name: '', role: '', summary: '', location: '' },
  stack: { frontend: ['Angular', 'TypeScript', 'SCSS', 'HTML'], backend: ['Java'], tools: [], ai: [] },
  experience: [],
  projects: [],
  education: [],
  languages: [],
  contacts: { email: '', website: '', linkedin: '', github: '' },
};

const EXPECTED = "Valentina's stack: front end: Angular, TypeScript, SCSS, HTML; back end: Java.";

function openStream(options: { signal?: AbortSignal; firstTokenDelayMs?: number; chunkDelayMs?: number } = {}): ChatStream {
  const client = createDemoClient({
    profile,
    firstTokenDelayMs: options.firstTokenDelayMs ?? 0,
    chunkDelayMs: options.chunkDelayMs ?? 0,
  });
  return client.messages.stream(
    {
      model: 'claude-haiku-5-5',
      max_tokens: 1024,
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello!' },
        { role: 'user', content: 'What is her tech stack?' },
      ],
    },
    { signal: options.signal },
  );
}

async function collect(stream: ChatStream): Promise<RawMessageStreamEvent[]> {
  const events: RawMessageStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const textOf = (events: RawMessageStreamEvent[]) =>
  events
    .map((event) => (event.type === 'content_block_delta' && event.delta.type === 'text_delta' ? event.delta.text : ''))
    .join('');

describe('createDemoClient', () => {
  it('emits the same event sequence as the real SDK stream', async () => {
    const events = await collect(openStream());
    const types = events.map((event) => event.type);

    expect(types[0]).toBe('message_start');
    expect(types[1]).toBe('content_block_start');
    expect(types.slice(2, -3).every((type) => type === 'content_block_delta')).toBe(true);
    expect(types.slice(-3)).toEqual(['content_block_stop', 'message_delta', 'message_stop']);

    const delta = events.find((event) => event.type === 'message_delta');
    expect(delta).toMatchObject({ delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 0 } });
  });

  it('answers the last user message, split into several small chunks', async () => {
    const events = await collect(openStream());
    const deltas = events.filter((event) => event.type === 'content_block_delta');
    expect(deltas.length).toBeGreaterThan(3);
    expect(textOf(events)).toBe(EXPECTED);
  });

  it('waits between chunks, like a real stream', async () => {
    const startedAt = performance.now();
    await collect(openStream({ firstTokenDelayMs: 20, chunkDelayMs: 5 }));
    // 20 ms before the first chunk + 5 ms between each of the following ones.
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(45);
  });

  it('stops with the SDK abort error when the caller signal aborts', async () => {
    const controller = new AbortController();
    const stream = openStream({ signal: controller.signal, chunkDelayMs: 50 });
    const received: RawMessageStreamEvent[] = [];

    await expect(
      (async () => {
        for await (const event of stream) {
          received.push(event);
          if (event.type === 'content_block_delta') controller.abort();
        }
      })(),
    ).rejects.toBeInstanceOf(APIUserAbortError);
    expect(textOf(received).length).toBeLessThan(EXPECTED.length);
  });

  it('stops when abort() is called on the stream', async () => {
    const stream = openStream({ chunkDelayMs: 50 });
    await expect(
      (async () => {
        for await (const event of stream) {
          if (event.type === 'content_block_delta') stream.abort();
        }
      })(),
    ).rejects.toBeInstanceOf(APIUserAbortError);
  });

  it('does not start when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(collect(openStream({ signal: controller.signal }))).rejects.toBeInstanceOf(APIUserAbortError);
  });
});

describe('chunkText', () => {
  it('splits into groups of 1–3 words and joins back to the exact text', () => {
    const text = 'Uno due tre quattro cinque sei sette.';
    const chunks = chunkText(text);
    expect(chunks).toEqual(['Uno due ', 'tre ', 'quattro cinque sei ', 'sette.']);
    expect(chunks.join('')).toBe(text);
  });

  it('returns no chunks for empty text', () => {
    expect(chunkText('')).toEqual([]);
  });
});
