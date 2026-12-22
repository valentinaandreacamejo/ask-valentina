import { describe, expect, it } from 'vitest';
import json from '../data/profile.json' with { type: 'json' };
import { buildDemoAnswer } from '../lib/demo/demo-answers.js';
import { localizeProfile, type Profile } from '../lib/profile.js';

const profile: Profile = json;

describe('localizeProfile', () => {
  it('picks one language and keeps plain strings', () => {
    const source: Profile = {
      ...profile,
      basics: { name: 'Vale', role: { it: 'Ruolo', en: 'Role', es: 'Rol' }, summary: '', location: 'Parma' },
    };
    expect(localizeProfile(source, 'es').basics).toEqual({ name: 'Vale', role: 'Rol', summary: '', location: 'Parma' });
    expect(localizeProfile(source, 'it').basics.role).toBe('Ruolo');
  });

  it('leaves nothing untranslated: same fields filled in, no language object left', () => {
    const filled = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(filled)
        : typeof value === 'object' && value !== null
          ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filled(item)]))
          : value !== '';
    const english = filled(localizeProfile(profile, 'en'));
    for (const language of ['it', 'es'] as const) {
      const localized = localizeProfile(profile, language);
      expect(filled(localized)).toEqual(english);
      expect(JSON.stringify(localized)).not.toMatch(/"(it|en|es)":/);
    }
  });

  it('keeps the same facts: every number in the English text is in the others', () => {
    const numbers = (text: string) => (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(',', '.')).sort();
    const english = localizeProfile(profile, 'en').experience;
    for (const language of ['it', 'es'] as const) {
      localizeProfile(profile, language).experience.forEach((entry, index) => {
        expect(numbers(entry.description + entry.period)).toEqual(
          numbers(english[index]!.description + english[index]!.period),
        );
      });
    }
  });
});

describe('demo answers from the real profile, in one language', () => {
  // Case-sensitive: "THE FUNKY VINO" is a title, not an untranslated text.
  const ENGLISH = /\b(the|with|and|of|years|first|completed|Present|basic)\b/;

  it.each([
    ['Che esperienza ha?', /Oggi.*Gestionali B2B/],
    ['Quali progetti ha fatto?', /Concept personale con un brand inventato/],
    ['Che formazione ha?', /primo anno completato/],
    ['Con quali tecnologie lavora?', /Docker \(uso base\)/],
    ['¿Cuál es su experiencia?', /Desarrolladora Frontend.*Presente.*Software de gestión/],
    ['¿Qué proyectos ha hecho?', /Concepto personal con una marca inventada/],
    ['¿Cuál es su formación?', /primer año completado.*Bolonia/],
    ['¿Con qué tecnologías trabaja?', /Docker \(nivel básico\)/],
  ])('"%s"', (question, expected) => {
    const answer = buildDemoAnswer(question, profile);
    expect(answer).toMatch(expected);
    expect(answer).not.toMatch(ENGLISH);
  });

  it('answers in English too', () => {
    expect(buildDemoAnswer('Tell me about her experience', profile)).toMatch(/Present.*Web and mobile B2B/);
  });
});
