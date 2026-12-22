import { ChatStreamError, type ChatStreamErrorInit } from '../data/chat-stream.models';
import { chatErrorText } from './chat-error-text';
import { CHAT_TRANSLATIONS, chatTranslator, type ChatTranslationKey } from './chat-translations';

describe('chat translations', () => {
  it('uses the same placeholders in every language', () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(CHAT_TRANSLATIONS.en) as ChatTranslationKey[]) {
      const expected = placeholders(CHAT_TRANSLATIONS.en[key]);
      expect(placeholders(CHAT_TRANSLATIONS.it[key]), `it ${key}`).toEqual(expected);
      expect(placeholders(CHAT_TRANSLATIONS.es[key]), `es ${key}`).toEqual(expected);
    }
  });
});

describe('chatErrorText', () => {
  const text = (init: ChatStreamErrorInit) =>
    chatErrorText(new ChatStreamError(init), chatTranslator('en'));

  it.each<[string, ChatStreamErrorInit, RegExp]>([
    ['no connection', { kind: 'network', code: 'network_error' }, /reach the server/],
    ['cut off', { kind: 'network', code: 'stream_interrupted' }, /cut off/],
    ['failed midway', { kind: 'stream', code: 'upstream_error' }, /cut off/],
    ['refusal', { kind: 'stream', code: 'refusal' }, /can't answer this one/],
    ['503', { kind: 'http', status: 503, code: 'upstream_busy' }, /Too many people/],
    ['400', { kind: 'http', status: 400, code: 'invalid_request' }, /went wrong/],
  ])('%s', (_label, init, expected) => {
    expect(text(init)).toMatch(expected);
  });

  it('says how long to wait after a 429', () => {
    const limit = (retryAfterSeconds: number | null) =>
      text({ kind: 'http', status: 429, code: 'rate_limited', retryAfterSeconds });
    expect(limit(3_592)).toContain('about 60 minutes');
    expect(limit(61)).toContain('about 2 minutes');
    expect(limit(30)).toContain('about a minute');
    expect(limit(null)).toContain('about 60 minutes');
  });
});
