import { APIUserAbortError } from '@anthropic-ai/sdk';
import type { RawMessageStreamEvent as MessageStreamEvent, MessageStreamParams } from '@anthropic-ai/sdk/resources';
import type { ChatClient, ChatStream } from '../chat-handler.js';
import type { Profile } from '../profile.js';
import { buildDemoAnswer } from './demo-answers.js';

export interface DemoClientOptions {
  profile: Profile;
  /** Pause before the first word, like the time to first token. */
  firstTokenDelayMs?: number;
  /** Pause between chunks. */
  chunkDelayMs?: number;
}

/**
 * A stand-in for the Anthropic client that implements the same ChatClient
 * interface and emits the same stream events, in the same order, as the real
 * SDK. The handler runs exactly the same code in both modes: SSE relay,
 * logging, cancellation. Only the source of the words changes.
 */
export function createDemoClient(options: DemoClientOptions): ChatClient {
  const { profile, firstTokenDelayMs = 300, chunkDelayMs = 35 } = options;
  return {
    messages: {
      stream(params, requestOptions) {
        const answer = buildDemoAnswer(lastUserText(params), profile);
        return new DemoStream(answer, String(params.model), { firstTokenDelayMs, chunkDelayMs }, requestOptions?.signal);
      },
    },
  };
}

function lastUserText(params: MessageStreamParams): string {
  const last = params.messages.findLast((message) => message.role === 'user');
  if (!last) return '';
  if (typeof last.content === 'string') return last.content;
  return last.content.map((block) => (block.type === 'text' ? block.text : '')).join(' ');
}

/**
 * Splits text into small chunks of 1–3 words, keeping the spaces, so that
 * joining the chunks gives back the exact text. The size pattern is fixed
 * (not random) so tests are deterministic.
 */
export function chunkText(text: string): string[] {
  const words = text.match(/\S+\s*/g) ?? [];
  const sizes = [2, 1, 3];
  const chunks: string[] = [];
  for (let index = 0, step = 0; index < words.length; step++) {
    const size = sizes[step % sizes.length]!;
    chunks.push(words.slice(index, index + size).join(''));
    index += size;
  }
  return chunks;
}

class DemoStream implements ChatStream {
  private readonly controller = new AbortController();

  constructor(
    private readonly answer: string,
    private readonly model: string,
    private readonly delays: { firstTokenDelayMs: number; chunkDelayMs: number },
    signal?: AbortSignal,
  ) {
    // Same behaviour as the SDK: the caller's signal aborts the stream.
    if (signal?.aborted) this.controller.abort();
    signal?.addEventListener('abort', () => this.controller.abort(), { once: true });
  }

  abort(): void {
    this.controller.abort();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<MessageStreamEvent> {
    const chunks = chunkText(this.answer);

    yield this.checked(messageStart(this.model));
    await this.sleep(this.delays.firstTokenDelayMs);
    yield this.checked({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '', citations: null } });

    for (const [index, text] of chunks.entries()) {
      if (index > 0) await this.sleep(this.delays.chunkDelayMs);
      yield this.checked({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
    }

    yield this.checked({ type: 'content_block_stop', index: 0 });
    yield this.checked({
      type: 'message_delta',
      delta: { container: null, stop_details: null, stop_reason: 'end_turn', stop_sequence: null },
      // No model ran, so no tokens were used: the logs show 0 in demo mode.
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
        output_tokens_details: null,
        server_tool_use: null,
      },
    });
    yield this.checked({ type: 'message_stop' });
  }

  /** Throws the SDK's own abort error, so the handler's existing abort path applies. */
  private checked(event: MessageStreamEvent): MessageStreamEvent {
    if (this.controller.signal.aborted) throw new APIUserAbortError();
    return event;
  }

  /** Waits, but wakes up immediately when the stream is aborted. */
  private sleep(ms: number): Promise<void> {
    const signal = this.controller.signal;
    if (ms <= 0 || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      }
      signal.addEventListener('abort', done, { once: true });
    });
  }
}

function messageStart(model: string): MessageStreamEvent {
  return {
    type: 'message_start',
    message: {
      id: 'msg_demo',
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      container: null,
      diagnostics: null,
      stop_details: null,
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation: null,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
        inference_geo: null,
        output_tokens_details: null,
        server_tool_use: null,
        service_tier: null,
        speed: null,
      },
    },
  };
}
