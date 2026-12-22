import Anthropic from '@anthropic-ai/sdk';
import profile from '../data/profile.json' with { type: 'json' };
import { createChatHandler, type ChatClient } from '../lib/chat-handler.js';
import { resolveChatMode } from '../lib/chat-mode.js';
import { API_TIMEOUT_MS, getAllowedOrigins, getRateLimit } from '../lib/config.js';
import { createDemoClient } from '../lib/demo/demo-client.js';
import { localizeProfile, type Profile } from '../lib/profile.js';
import { InMemoryRateLimiter } from '../lib/rate-limit.js';
import { buildSystemPrompt } from '../lib/system-prompt.js';

/**
 * POST /api/chat — wiring only; the logic lives in /lib.
 *
 * Module scope survives between invocations on a warm instance, so the
 * rate limiter, the system prompt and the clients are created once.
 */

const typedProfile: Profile = profile;

const { mode, warning } = resolveChatMode();
if (warning) console.warn(JSON.stringify({ route: '/api/chat', warning }));

let liveClient: ChatClient | null = null;

/** Live mode. The key is read only from the environment and never logged. */
function getLiveClient(): ChatClient | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  liveClient ??= new Anthropic({ apiKey, timeout: API_TIMEOUT_MS });
  return liveClient;
}

/** Demo mode: scripted answers from profile.json. Never reads the key, never calls the API. */
const demoClient = createDemoClient({ profile: typedProfile });

const handleChat = createChatHandler({
  mode,
  rateLimiter: new InMemoryRateLimiter(getRateLimit()),
  allowedOrigins: getAllowedOrigins(),
  // One language is enough: the model answers in the visitor's, and all three would only add tokens to pay for.
  systemPrompt: buildSystemPrompt(localizeProfile(typedProfile, 'en')),
  getClient: mode === 'demo' ? () => demoClient : getLiveClient,
});

export default {
  fetch: handleChat,
};
