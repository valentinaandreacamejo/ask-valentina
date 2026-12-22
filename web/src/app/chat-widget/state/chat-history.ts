import type { ChatMessage } from '../data/chat-stream.models';
import type { ChatExchange } from './chat.store';

/** The API's own limits (lib/config.ts): past these it answers 400. */
export const CHAT_LIMITS = {
  maxMessages: 20,
  maxMessageChars: 1_000,
  maxTotalChars: 8_000,
} as const;

/** The API counts characters, not UTF-16 units: an emoji is one. */
const countChars = (text: string): number => [...text].length;

const cut = (text: string): string => [...text].slice(0, CHAT_LIMITS.maxMessageChars).join('');

/**
 * The conversation to send with a new question: as many recent complete
 * exchanges as the limits allow. Stopped and failed answers are left out,
 * because the bot should not build on half a sentence.
 */
export function buildHistory(
  exchanges: readonly ChatExchange[],
  question: string,
): readonly ChatMessage[] {
  const messages: ChatMessage[] = [{ role: 'user', content: cut(question) }];
  let total = countChars(messages[0]!.content);

  for (const exchange of [...exchanges].reverse()) {
    if (exchange.status !== 'done' || !exchange.answer.trim()) continue;

    const answer = cut(exchange.answer);
    total += countChars(exchange.question) + countChars(answer);
    if (messages.length + 2 > CHAT_LIMITS.maxMessages || total > CHAT_LIMITS.maxTotalChars) break;

    messages.unshift(
      { role: 'user', content: exchange.question },
      { role: 'assistant', content: answer },
    );
  }
  return messages;
}
