import { describe, expect, it } from 'vitest';
import profile from '../data/profile.json' with { type: 'json' };
import { localizeProfile } from '../lib/profile.js';
import { buildSystemPrompt } from '../lib/system-prompt.js';

describe('buildSystemPrompt', () => {
  it('asks for a neutral refusal, without contacts, on job search, availability and salary', () => {
    const rules = buildSystemPrompt(localizeProfile(profile, 'en')).split('Topics you never discuss')[1];
    expect(rules).toMatch(/available.*looking for a job/);
    expect(rules).toContain('salary');
    expect(rules).toContain('reply neutrally');
    expect(rules).toContain('do not suggest contacting Valentina');
    expect(rules).not.toMatch(/(?<!not )suggest contacting/);
  });

  it('answers which company she works for, with the words of the profile', () => {
    const prompt = buildSystemPrompt(localizeProfile(profile, 'en'));
    const [allowed, never] = prompt.split('Topics you never discuss');
    expect(allowed).toContain('for which company she works, answer with her current role and organization');
    expect(never).not.toMatch(/employer/);
    expect(prompt).toContain('KEDOS srl, Parma');
  });
});
