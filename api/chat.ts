import Anthropic from '@anthropic-ai/sdk';
import profile from '../data/profile.json' with { type: 'json' };
import { createChatHandler, type ChatClient } from '../lib/chat-handler.js';
import { API_TIMEOUT_MS, getAllowedOrigins, RATE_LIMIT } from '../lib/config.js';
import type { Profile } from '../lib/profile.js';
import { InMemoryRateLimiter } from '../lib/rate-limit.js';
import { buildSystemPrompt } from '../lib/system-prompt.js';

/**
 * POST /api/chat — wiring only; the logic lives in /lib.
 *
 * Module scope survives between invocations on a warm instance, so the
 * rate limiter, the system prompt and the client are created once.
 */

const typedProfile: Profile = profile;

let client: ChatClient | null = null;

/** The key is read only from the environment and never logged. */
function getClient(): ChatClient | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  client ??= new Anthropic({ apiKey, timeout: API_TIMEOUT_MS });
  return client;
}

const handleChat = createChatHandler({
  rateLimiter: new InMemoryRateLimiter(RATE_LIMIT),
  allowedOrigins: getAllowedOrigins(),
  systemPrompt: buildSystemPrompt(typedProfile),
  getClient,
});

export default {
  fetch: handleChat,
};
