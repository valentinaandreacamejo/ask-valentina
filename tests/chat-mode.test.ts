import { describe, expect, it } from 'vitest';
import { resolveChatMode } from '../lib/chat-mode.js';

const KEY = 'test-key';

describe('resolveChatMode', () => {
  it.each([
    ['CHAT_MODE=demo, key present', { CHAT_MODE: 'demo', ANTHROPIC_API_KEY: KEY }, 'demo'],
    ['CHAT_MODE=demo, no key', { CHAT_MODE: 'demo' }, 'demo'],
    ['CHAT_MODE=live, key present', { CHAT_MODE: 'live', ANTHROPIC_API_KEY: KEY }, 'live'],
    // Explicit live without a key stays live: the handler then answers 500 server_misconfigured.
    ['CHAT_MODE=live, no key', { CHAT_MODE: 'live' }, 'live'],
    ['CHAT_MODE unset, key present', { ANTHROPIC_API_KEY: KEY }, 'live'],
    ['CHAT_MODE unset, no key', {}, 'demo'],
    ['CHAT_MODE empty, empty key', { CHAT_MODE: '', ANTHROPIC_API_KEY: '' }, 'demo'],
    ['CHAT_MODE with spaces and capitals', { CHAT_MODE: '  Demo ', ANTHROPIC_API_KEY: KEY }, 'demo'],
    ['CHAT_MODE=LIVE', { CHAT_MODE: 'LIVE', ANTHROPIC_API_KEY: KEY }, 'live'],
  ])('%s → %s', (_label, env, expected) => {
    expect(resolveChatMode(env)).toEqual({ mode: expected });
  });

  it('falls back to demo with a warning on an unknown value, even with a key', () => {
    const result = resolveChatMode({ CHAT_MODE: 'production', ANTHROPIC_API_KEY: KEY });
    expect(result.mode).toBe('demo');
    expect(result.warning).toMatch(/Unknown CHAT_MODE/);
  });

  it('does not echo the unknown value in the warning', () => {
    const result = resolveChatMode({ CHAT_MODE: 'sk-ant-pasted-in-the-wrong-variable' });
    expect(result.warning).not.toContain('sk-ant');
  });
});
