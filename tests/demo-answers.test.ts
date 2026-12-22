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
    ['¿Cuánto gana?', 'refusal'],
    ['¿Está buscando trabajo?', 'refusal'],
    ['Is she available to start?', 'refusal'],
    ['¿Está disponible?', 'refusal'],
    // Current employer: answered with role and company
    ['Who is her current employer?', 'employer'],
    ['Where does she work now?', 'employer'],
    ['¿Para quién trabaja?', 'employer'],
    ['Per quale azienda lavora?', 'employer'],
    ["Come si chiama l'azienda in cui lavora?", 'employer'],
    ['Dove lavora?', 'employer'],
    ['Which company does she work for?', 'employer'],
    ['What company is she working for?', 'employer'],
    ['¿En qué empresa trabaja?', 'employer'],
    // Past jobs are experience, not the current employer
    ['Per quali aziende ha lavorato?', 'experience'],
    ['Which companies has she worked for?', 'experience'],
    ['¿En qué empresas ha trabajado?', 'experience'],
    // Fallback
    ['Ciao!', 'fallback'],
    ["What's the weather like?", 'fallback'],
  ])('"%s" → %s', (question, topic) => {
    expect(detectTopic(question)).toBe(topic);
  });

  it('checks the refusal before any other topic', () => {
    expect(detectTopic('Che stack usa e quanto guadagna?')).toBe('refusal');
    expect(detectTopic('What projects has she built, and is she open to work?')).toBe('refusal');
    expect(detectTopic('Per quale azienda lavora e quanto guadagna?')).toBe('refusal');
    expect(detectTopic('Which company does she work for, and is she looking for a new job?')).toBe('refusal');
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
    ['Sta cercando lavoro?', 'it'],
    ['Quanto guadagna?', 'it'],
    ['Per quale azienda lavora?', 'it'],
    ['Which company does she work for?', 'en'],
    ['Is she looking for work?', 'en'],
    // No ¿ or ñ: only the words can tell Spanish from Italian
    ['Esta buscando trabajo?', 'es'],
    ['Busca trabajo?', 'es'],
    ['En que empresa trabaja?', 'es'],
    // "cerca", "con", "ha", "del", "una" exist in both languages
    ['Cerca lavoro?', 'it'],
    ['Trabaja cerca de Parma?', 'es'],
    ['Donde ha trabajado?', 'es'],
    ['Dove ha lavorato?', 'it'],
    ['Trabaja con Angular?', 'es'],
    ['Lavora con Angular?', 'it'],
    ['Parlami del suo lavoro', 'it'],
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

  it('lists her positions with the latest description', () => {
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

  it.each([
    ['Sta cercando lavoro?', /^Qui rispondo solo a domande sul profilo professionale/],
    ['Quanto guadagna?', /^Qui rispondo solo a domande sul profilo professionale/],
    ['È disponibile per un nuovo lavoro?', /^Qui rispondo solo a domande sul profilo professionale/],
    ["What's her salary?", /^I only answer questions about Valentina's professional profile/],
    ['¿Está buscando trabajo?', /^Aquí solo respondo a preguntas sobre el perfil profesional/],
  ])('"%s" → neutral refusal, without contacts', (question, expected) => {
    const answer = buildDemoAnswer(question, filledProfile);
    expect(answer).toMatch(expected);
    expect(answer).not.toMatch(/@|linkedin|github|http|contatt|contact|scriv|write|escrib/i);
  });

  it.each([
    ['Per quale azienda lavora?', 'Valentina lavora come Front-end developer presso Software house, Parma (2023 — today).'],
    ['Which company does she work for?', 'Valentina works as Front-end developer at Software house, Parma (2023 — today).'],
    ['¿En qué empresa trabaja?', 'Valentina trabaja como Front-end developer en Software house, Parma (2023 — today).'],
  ])('"%s" → role and company of the current position', (question, expected) => {
    expect(buildDemoAnswer(question, filledProfile)).toBe(expected);
  });

  it('answers about past companies', () => {
    expect(buildDemoAnswer('Per quali aziende ha lavorato?', filledProfile)).toMatch(/^Le sue esperienze: Front-end developer/);
  });

  it('when nothing matches, says who she is from the profile, then suggests questions', () => {
    expect(buildDemoAnswer('Ciao, chi sei?', filledProfile)).toBe(
      'In questa demo rispondo a domande su stack, esperienza, progetti, formazione e contatti. ' +
        'In breve: Valentina lavora come Front-end developer presso Software house, Parma. ' +
        'Builds B2B web and mobile apps in Angular. ' +
        'Prova, per esempio: "Con quali tecnologie lavora?" oppure "Che progetti ha realizzato?"',
    );
  });
});

describe('buildDemoAnswer with an empty profile (no invented facts)', () => {
  const profile = emptyProfile;

  it('says the stack is not in the profile yet', () => {
    expect(buildDemoAnswer('What is her tech stack?', profile)).toBe("The profile doesn't include her tech stack yet.");
  });

  it('falls back to the topic list when the profile has no current role to describe', () => {
    expect(buildDemoAnswer('Ciao, chi sei?', profile)).toMatch(/^Posso rispondere su stack, esperienza/);
  });

  it('without a role, does not name an employer it cannot place', () => {
    expect(buildDemoAnswer('Per quale azienda lavora?', profile)).toBe(
      'Il profilo non contiene ancora informazioni sul suo lavoro attuale.',
    );
  });

  it('uses the label of the current position, and nothing else', () => {
    expect(buildDemoAnswer('Che esperienza ha?', profile)).toBe('Le sue esperienze: Software house, Parma.');
  });

  it.each([
    ['¿Qué proyectos ha hecho?', 'El perfil todavía no incluye información sobre sus proyectos.'],
    ['Che formazione ha?', 'Il profilo non contiene ancora informazioni sulla sua formazione.'],
    ['How can I contact her?', "The profile doesn't include her contacts yet."],
  ])('"%s" → no data', (question, expected) => {
    expect(buildDemoAnswer(question, profile)).toBe(expected);
  });
});

describe('list length', () => {
  const [job] = filledProfile.experience;
  const [project] = filledProfile.projects;
  const [school] = filledProfile.education;
  const times = <T>(count: number, make: (n: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i + 1));
  const withItems = (count: number): Profile => ({
    ...filledProfile,
    experience: times(count, (n) => ({ ...job!, role: `Job ${n}` })),
    projects: times(count, (n) => ({ ...project!, title: `Project ${n}` })),
    education: times(count, (n) => ({ ...school!, degree: `Degree ${n}` })),
  });

  it('shows all the education entries', () => {
    const answer = buildDemoAnswer('Che formazione ha?', withItems(5));
    for (let n = 1; n <= 5; n++) expect(answer).toContain(`Degree ${n}`);
  });

  it.each([
    ['Quali progetti ha fatto?', 'Sono 3 dei 5 progetti nel profilo.'],
    ['Show me some projects', 'These are 3 of the 5 projects in the profile.'],
    ['¿Qué proyectos ha hecho?', 'Son 3 de los 5 proyectos del perfil.'],
    ['Che esperienza ha?', 'Sono 3 delle 5 esperienze nel profilo.'],
    ['Tell me about her experience', 'These are 3 of the 5 positions in the profile.'],
    ['¿Cuál es su experiencia?', 'Son 3 de las 5 experiencias del perfil.'],
  ])('"%s" → says when items are left out', (question, note) => {
    expect(buildDemoAnswer(question, withItems(5))).toContain(note);
    expect(buildDemoAnswer(question, withItems(3))).not.toContain(note.slice(0, 6));
  });
});
