import { CHAT_LIMITS, buildHistory } from './chat-history';
import type { ChatExchange, ExchangeStatus } from './chat.store';

const exchange = (
  question: string,
  answer: string,
  status: ExchangeStatus = 'done',
): ChatExchange => ({ id: 1, question, answer, status });

describe('buildHistory', () => {
  it('sends just the question when there is nothing before', () => {
    expect(buildHistory([], 'Ciao')).toEqual([{ role: 'user', content: 'Ciao' }]);
  });

  it('puts complete exchanges before the question, in order', () => {
    const history = buildHistory([exchange('Q1', 'A1'), exchange('Q2', 'A2')], 'Q3');
    expect(history.map((m) => `${m.role}:${m.content}`)).toEqual([
      'user:Q1',
      'assistant:A1',
      'user:Q2',
      'assistant:A2',
      'user:Q3',
    ]);
  });

  it('leaves out stopped, failed and empty answers', () => {
    const history = buildHistory(
      [
        exchange('Q1', 'Half', 'stopped'),
        exchange('Q2', 'Half', 'failed'),
        exchange('Q3', ' '),
        exchange('Q4', 'A4'),
      ],
      'Q5',
    );
    expect(history.map((m) => m.content)).toEqual(['Q4', 'A4', 'Q5']);
  });

  it('drops the oldest exchanges over the message limit', () => {
    const many = Array.from({ length: 30 }, (_, i) => exchange(`Q${i}`, `A${i}`));
    const history = buildHistory(many, 'New');
    expect(history.length).toBeLessThanOrEqual(CHAT_LIMITS.maxMessages);
    expect(history[0]).toEqual({ role: 'user', content: 'Q21' });
    expect(history.at(-1)?.content).toBe('New');
  });

  it('shortens long answers and respects the total limit', () => {
    const long = Array.from({ length: 9 }, () => exchange('Q', '👩'.repeat(3_000)));
    const history = buildHistory(long, 'New');
    const sizes = history.map((m) => [...m.content].length);
    expect(Math.max(...sizes)).toBe(CHAT_LIMITS.maxMessageChars);
    expect(sizes.reduce((a, b) => a + b)).toBeLessThanOrEqual(CHAT_LIMITS.maxTotalChars);
    expect(history[0]?.role).toBe('user');
  });
});
