import { describe, expect, it } from 'vitest';
import profile from '../data/profile.json' with { type: 'json' };
import { buildSystemPrompt } from '../lib/system-prompt.js';

describe('buildSystemPrompt', () => {
  it('asks for a neutral refusal, without contacts, on job, salary and employer questions', () => {
    const rules = buildSystemPrompt(profile).split('Topics you never discuss')[1];
    expect(rules).toContain('reply neutrally');
    expect(rules).toContain('do not suggest contacting Valentina');
    expect(rules).not.toMatch(/(?<!not )suggest contacting/);
  });
});
