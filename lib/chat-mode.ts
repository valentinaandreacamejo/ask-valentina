export type ChatMode = 'demo' | 'live';

export interface ChatModeResolution {
  mode: ChatMode;
  /** Set when CHAT_MODE has a value we don't recognise (the caller logs it). */
  warning?: string;
}

/**
 * Decides whether answers come from the Claude API (live) or from the
 * scripted demo client (demo), from CHAT_MODE and ANTHROPIC_API_KEY.
 *
 * - CHAT_MODE=demo → demo, even when a key is present.
 * - CHAT_MODE=live → live. Without a key the handler answers 500
 *   server_misconfigured: an explicit choice that can't be honoured is a
 *   configuration error and must be visible, not hidden behind fake answers.
 * - CHAT_MODE unset → live if the key is present, demo otherwise.
 * - Any other value → demo, with a warning: when in doubt, don't spend money.
 */
export function resolveChatMode(env: Record<string, string | undefined> = process.env): ChatModeResolution {
  const raw = env.CHAT_MODE?.trim().toLowerCase() ?? '';

  if (raw === 'demo' || raw === 'live') return { mode: raw };
  if (raw === '') return { mode: env.ANTHROPIC_API_KEY ? 'live' : 'demo' };

  return {
    mode: 'demo',
    // The value itself is not echoed: env values do not belong in logs.
    warning: 'Unknown CHAT_MODE value: expected "demo" or "live". Falling back to demo.',
  };
}
