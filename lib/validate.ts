import { INPUT_LIMITS, type InputLimits } from './config.js';

/** The only message shape the API accepts from the browser: plain text turns. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ValidationErrorCode = 'invalid_json' | 'invalid_request' | 'payload_too_large';

export type ValidationResult =
  | { ok: true; messages: ChatMessage[] }
  | { ok: false; status: 400 | 413; code: ValidationErrorCode; error: string };

function fail(error: string, code: ValidationErrorCode = 'invalid_request'): ValidationResult {
  return { ok: false, status: code === 'payload_too_large' ? 413 : 400, code, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses and validates the raw request body.
 *
 * Checks the size before JSON.parse, so an oversized body is never parsed.
 * Only `role` and `content` are copied from each message: any extra field
 * (cache_control, tool blocks, a smuggled "system" key…) is dropped.
 */
export function parseChatBody(rawBody: string, limits: InputLimits = INPUT_LIMITS): ValidationResult {
  if (new TextEncoder().encode(rawBody).byteLength > limits.maxBodyBytes) {
    return fail(`Request body exceeds ${limits.maxBodyBytes} bytes.`, 'payload_too_large');
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return fail('Request body is not valid JSON.', 'invalid_json');
  }

  return validateChatBody(body, limits);
}

export function validateChatBody(body: unknown, limits: InputLimits = INPUT_LIMITS): ValidationResult {
  if (!isRecord(body) || !Array.isArray(body.messages)) {
    return fail('Body must be an object with a "messages" array.');
  }

  const raw = body.messages;
  if (raw.length === 0) {
    return fail('"messages" must contain at least one message.');
  }
  if (raw.length > limits.maxMessages) {
    return fail(`"messages" can contain at most ${limits.maxMessages} messages.`);
  }

  const messages: ChatMessage[] = [];
  let totalChars = 0;

  for (const [index, item] of raw.entries()) {
    if (!isRecord(item)) {
      return fail(`messages[${index}] must be an object.`);
    }

    const { role, content } = item;
    if (role !== 'user' && role !== 'assistant') {
      return fail(`messages[${index}].role must be "user" or "assistant".`);
    }
    if (typeof content !== 'string') {
      return fail(`messages[${index}].content must be a string.`);
    }
    if (content.trim().length === 0) {
      return fail(`messages[${index}].content must not be empty.`);
    }

    // Count Unicode code points, not UTF-16 units, so an emoji counts as one character.
    const chars = [...content].length;
    if (chars > limits.maxMessageChars) {
      return fail(`messages[${index}].content exceeds ${limits.maxMessageChars} characters.`);
    }
    totalChars += chars;
    if (totalChars > limits.maxTotalChars) {
      return fail(`The conversation exceeds ${limits.maxTotalChars} characters in total.`);
    }

    // The Messages API needs strictly alternating turns that start with the user.
    const expectedRole = index % 2 === 0 ? 'user' : 'assistant';
    if (role !== expectedRole) {
      return fail(`messages[${index}].role must be "${expectedRole}": turns must alternate, starting with "user".`);
    }

    messages.push({ role, content });
  }

  // No assistant prefill: the last turn must be the visitor's question.
  if (messages.at(-1)?.role !== 'user') {
    return fail('The last message must have role "user".');
  }

  return { ok: true, messages };
}
