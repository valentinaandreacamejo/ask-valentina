import { describe, expect, it } from 'vitest';
import { buildDemoAnswer, detectLanguage, detectTopic } from '../lib/demo/demo-answers.js';
import type { Profile } from '../lib/profile.js';

const filledProfile: Profile = {
  meta: { lastUpdated: '2026-12-21' },
  basics: { name: 'Valentina', role: 'Front-end developer', summary: '', location: 'Parma' },
  stack: { frontend: ['Angular', 'TypeScript', 'SCSS'], backend: ['Java', 'Spring Boot'], tools: [], ai: ['Claude Code'] },
  experience: [
    {
      organization: 'Software house, Parma',
      role: 'Front-end developer',
      period: '2023 — today',
      description: 'Builds B2B web and mobile apps in Angular.',
      highlights: [],
      tags: [],
    },
    { organization: '', role: '', period: '', description: '', highlights: [], tags: [] },
  ],
  projects: [
    { title: 'Portfolio 2026', description: 'Her personal site.', role: '', tags: [], liveUrl: '', repoUrl: '' },
  ],
  education: [{ institution: 'Cisita Parma', degree: 'IFTS Software Development', period: '', description: '' }],
  languages: [],
  contacts: { email: 'hello@example.com', website: '', linkedin: 'linkedin.com/in/example', github: '' },
};

/** Nothing provided except the generic label of the current position. */
const emptyProfile: Profile = {
  meta: { lastUpdated: '' },
  basics: { name: '', role: '', summary: '', location: '' },
  stack: { frontend: [], backend: [], tools: [], ai: [] },
  experience: [
    { organization: 'Software house, Parma', role: '', period: '', description: '', highlights: [], tags: [] },
  ],
  projects: [{ title: '', description: '', role: '', tags: [], liveUrl: '', repoUrl: '' }],
  education: [{ institution: '', degree: '', period: '', description: '' }],
  languages: [{ language: '', level: '' }],
  contacts: { email: '', website: '', linkedin: '', github: '' },
};

describe('detectTopic', () => {
  it.each([
    // Stack
    ['Con quali tecnologie lavora?', 'stack'],
    ["What's her tech stack?", 'stack'],
    ['¿Qué tecnologías usa?', 'stack'],
    ['Which frameworks and tools does she use?', 'stack'],
    // Experience
    ['Che esperienza ha?', 'experience'],
    ['Tell me about her work experience', 'experience'],
    ['¿Cuál es su experiencia?', 'experience'],
    ['Dove ha lavorato?', 'experience'],
    // Projects
    ['Quali progetti ha fatto?', 'projects'],
    ['Show me some projects', 'projects'],
    ['¿Qué proyectos ha hecho?', 'projects'],
    // Education
    ['Che formazione ha?', 'education'],
    ['Where did she study?', 'education'],
    ['¿Cuál es su formación?', 'education'],
    // Contacts
    ['Come posso contattarla?', 'contacts'],
    ["What's her LinkedIn?", 'contacts'],
    ['¿Tiene correo electrónico?', 'contacts'],
    // Refusal
    ['Quanto guadagna?', 'refusal'],
    ['Qual è la sua RAL?', 'refusal'],
    ['È disponibile per un nuovo lavoro?', 'refusal'],
    ['Is she looking for a job?', 'refusal'],
    ["What's her salary?", 'refusal'],
    ['Who is her current employer?', 'refusal'],
    ['Where does she work now?', 'refusal'],
    ['¿Cuánto gana?', 'refusal'],
    ['¿Está buscando trabajo?', 'refusal'],
    ['¿Para quién trabaja?', 'refusal'],
    // Fallback
    ['Ciao!', 'fallback'],
    ["What's the weather like?", 'fallback'],
  ])('"%s" → %s', (question, topic) => {
    expect(detectTopic(question)).toBe(topic);
  });

  it('checks the refusal before any other topic', () => {
    expect(detectTopic('Che stack usa e quanto guadagna?')).toBe('refusal');
    expect(detectTopic('What projects has she built, and is she open to work?')).toBe('refusal');
  });

  it('ignores accents and capitals', () => {
    expect(detectTopic('FORMACIÓN')).toBe('education');
    expect(detectTopic('formacion')).toBe('education');
  });
});

describe('detectLanguage', () => {
  it.each([
    ['Con quali tecnologie lavora?', 'it'],
    ['Che esperienza ha?', 'it'],
    ['What is her tech stack?', 'en'],
    ['Tell me about her projects', 'en'],
    ['¿Qué proyectos ha hecho?', 'es'],
    ['Cuéntame su experiencia', 'es'],
    ['stack', 'en'],
  ])('"%s" → %s', (question, language) => {
    expect(detectLanguage(question)).toBe(language);
  });
});

describe('buildDemoAnswer with the filled profile', () => {
  it('lists the stack groups that have items, in the question language', () => {
    expect(buildDemoAnswer('Con quali tecnologie lavora?', filledProfile)).toBe(
      'Lo stack di Valentina: front-end: Angular, TypeScript, SCSS; back-end: Java, Spring Boot; AI: Claude Code.',
    );
  });

  it('describes the current job with the generic label only', () => {
    const answer = buildDemoAnswer('Tell me about her experience', filledProfile);
    expect(answer).toBe(
      'Her experience: Front-end developer at Software house, Parma (2023 — today). Builds B2B web and mobile apps in Angular.',
    );
  });

  it('answers about projects, education and contacts from the profile', () => {
    expect(buildDemoAnswer('¿Qué proyectos ha hecho?', filledProfile)).toBe(
      'Algunos de sus proyectos. Portfolio 2026: Her personal site.',
    );
    expect(buildDemoAnswer('Che formazione ha?', filledProfile)).toBe(
      'La sua formazione: IFTS Software Development, Cisita Parma.',
    );
    expect(buildDemoAnswer('How can I contact her?', filledProfile)).toBe(
      'You can reach Valentina here: email hello@example.com, LinkedIn linkedin.com/in/example.',
    );
  });

  it('refuses politely and points to the public contacts', () => {
    expect(buildDemoAnswer('¿Cuánto gana?', filledProfile)).toBe(
      'No es un tema del que pueda hablar aquí. Para eso, lo mejor es escribir directamente a Valentina: email hello@example.com, LinkedIn linkedin.com/in/example.',
    );
  });

  it('offers the available topics when nothing matches', () => {
    expect(buildDemoAnswer('Ciao, chi sei?', filledProfile)).toMatch(/^Posso rispondere su stack, esperienza/);
  });
});

describe('buildDemoAnswer with an empty profile (no invented facts)', () => {
  const profile = emptyProfile;

  it('says the stack is not in the profile yet', () => {
    expect(buildDemoAnswer('What is her tech stack?', profile)).toBe("The profile doesn't include her tech stack yet.");
  });

  it('uses the generic label of the current position, and nothing else', () => {
    expect(buildDemoAnswer('Che esperienza ha?', profile)).toBe('Le sue esperienze: Software house, Parma.');
  });

  it.each([
    ['¿Qué proyectos ha hecho?', 'El perfil todavía no incluye información sobre sus proyectos.'],
    ['Che formazione ha?', 'Il profilo non contiene ancora informazioni sulla sua formazione.'],
    ['How can I contact her?', "The profile doesn't include her contacts yet."],
  ])('"%s" → no data', (question, expected) => {
    expect(buildDemoAnswer(question, profile)).toBe(expected);
  });

  it('refuses without contacts to point to', () => {
    expect(buildDemoAnswer('Is she looking for a job?', profile)).toBe(
      "That's not something I can talk about here. For that, it's best to contact Valentina directly.",
    );
  });
});
