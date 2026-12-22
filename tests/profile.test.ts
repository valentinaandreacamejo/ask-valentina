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
    ['Che esperienza ha?', /presso KEDOS srl, Parma \(2023 — Oggi\).*Sviluppa gestionali B2B.*Angular 20.*circa il 70% del suo lavoro/],
    ['Quali progetti ha fatto?', /Concept personale con un brand inventato/],
    ['Che formazione ha?', /primo anno completato/],
    ['Con quali tecnologie lavora?', /Docker \(uso base\)/],
    ['¿Cuál es su experiencia?', /Desarrolladora Frontend en KEDOS srl, Parma \(2023 — Presente\).*software de gestión B2B.*70% de su trabajo/],
    ['Per quale azienda lavora?', /^Valentina Andrea Camejo lavora come Frontend Developer presso KEDOS srl, Parma \(2023 — Oggi\)\.$/],
    ['¿En qué empresa trabaja?', /^Valentina Andrea Camejo trabaja como Desarrolladora Frontend en KEDOS srl, Parma \(2023 — Presente\)\.$/],
    ['¿Qué proyectos ha hecho?', /Concepto personal con una marca inventada/],
    ['¿Cuál es su formación?', /primer año completado.*Bolonia/],
    ['¿Con qué tecnologías trabaja?', /Docker \(nivel básico\)/],
  ])('"%s"', (question, expected) => {
    const answer = buildDemoAnswer(question, profile);
    expect(answer).toMatch(expected);
    expect(answer).not.toMatch(ENGLISH);
  });

  it.each([
    ['Ciao!', /^In questa demo.*lavora come Frontend Developer presso KEDOS srl, Parma\. Sviluppa gestionali B2B/],
    ['¡Hola!', /^En esta demo.*trabaja como Desarrolladora Frontend en KEDOS srl, Parma\. Desarrolla software de gestión/],
  ])('a question it cannot place still gets a useful answer: "%s"', (question, expected) => {
    const answer = buildDemoAnswer(question, profile);
    expect(answer).toMatch(expected);
    expect(answer).not.toMatch(ENGLISH);
  });

  it('answers in English too', () => {
    expect(buildDemoAnswer('Tell me about her experience', profile)).toMatch(/at KEDOS srl, Parma \(2023 — Present\).*B2B web and mobile management software.*about 70% of her work/);
    expect(buildDemoAnswer('Which company does she work for?', profile)).toBe(
      'Valentina Andrea Camejo works as Frontend Developer at KEDOS srl, Parma (2023 — Present).',
    );
  });
});
