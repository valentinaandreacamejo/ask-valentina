/** One Server-Sent Event as sent by the API: a name and a JSON payload. */
export interface SseMessage {
  event: string;
  data: unknown;
}

/**
 * Turns the bytes of the response into complete events.
 *
 * Network chunks ignore event boundaries: a chunk can hold several events, half
 * of one, or half of a character. So the parser keeps what is still incomplete
 * until the next chunk. It has state: create one per response.
 */
export class SseParser {
  private readonly decoder = new TextDecoder();
  private pending = '';

  /** Adds a chunk and returns the events it completes, if any. */
  push(chunk: Uint8Array): SseMessage[] {
    // `stream: true` makes the decoder hold back the first bytes of a split character.
    this.pending += this.decoder.decode(chunk, { stream: true });

    const blocks = this.pending.split('\n\n');
    // The last block has no blank line after it yet: it is incomplete (or empty).
    this.pending = blocks.pop() ?? '';
    return blocks.map(parseBlock);
  }
}

/** The API always writes one `event:` line and one `data:` line per event. */
function parseBlock(block: string): SseMessage {
  let event = '';
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith('event: ')) event = line.slice('event: '.length);
    if (line.startsWith('data: ')) data = line.slice('data: '.length);
  }
  return { event, data: data ? JSON.parse(data) : null };
}
