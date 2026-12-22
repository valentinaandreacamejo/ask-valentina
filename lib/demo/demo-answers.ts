import { localizeProfile, type PlainProfile, type Profile, type ProfileLanguage } from '../profile.js';

/**
 * Scripted answers for demo mode: no AI, just keyword matching over the last
 * question, with every fact taken from profile.json. Same rules as the live
 * bot: nothing invented, short replies, the visitor's language, and a neutral
 * refusal for salary, availability and job-search questions. Asked where she
 * works, it gives her current role and company.
 */

export type DemoLanguage = ProfileLanguage;
export type DemoTopic = 'refusal' | 'employer' | 'stack' | 'experience' | 'projects' | 'education' | 'contacts' | 'fallback';

/** Lowercase, accents removed: "Formación" and "formacion" match the same keyword. */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/**
 * Keywords per topic in Italian, English and Spanish, matched at the start of
 * a word ("tecnolog" matches "tecnologie", "technology", "tecnologías").
 * Order matters: the refusal is checked first, so "what stack does she use
 * and how much does she earn?" is refused, not half-answered.
 * The current employer comes before experience, which also matches "azienda".
 */
const TOPIC_PATTERNS: ReadonlyArray<[Exclude<DemoTopic, 'fallback'>, RegExp]> = [
  [
    'refusal',
    new RegExp(
      [
        // Italian
        'stipend', 'ral\\b', 'retribuzion', 'compens', 'guadagn', 'tariff', 'disponibil', 'cerca (un )?lavoro',
        'cercando (un )?lavoro', 'cerchi (un )?lavoro', 'nuovo lavoro', 'cambiare lavoro', 'offert[ae] di lavoro',
        'assum', 'preavviso',
        // English
        'salar', 'pay\\b', 'paid\\b', 'earn', 'compensation', 'rates?\\b', 'available', 'availability',
        'looking for (a )?(new )?(job|role|position|work)', 'job search', 'open to (work|offers|new)', 'hiring',
        'hire\\b', 'notice period',
        // Spanish
        'sueldo', 'remuneraci', 'cobra', 'gana\\b', 'disponib', 'busca(ndo)? (un )?(trabajo|empleo)',
        'nuevo (trabajo|empleo)', 'oferta', 'contratar',
      ]
        .map((keyword) => `\\b${keyword}`)
        .join('|'),
    ),
  ],
  [
    // The current employer, in the present tense only: "per quali aziende ha lavorato?" is experience.
    'employer',
    new RegExp(
      [
        // Italian
        'datore di lavoro', 'azienda attuale', 'per chi lavora', 'dove lavora\\b',
        '(per|in|con|presso) (quale|che) (azienda|societa|ditta) (lavora|sta lavorando)\\b',
        '(azienda|societa|ditta) (in cui|per cui|per la quale|dove) (lavora|sta lavorando)\\b',
        // English
        'employer', 'who does she work for', 'where does she work', 'current company',
        'company (does she|is she|she|she is) (currently |now )?work(s|ing)?\\b',
        // Spanish
        'empleador', 'donde trabaja\\b', 'para quien trabaja',
        '(en|para|con) que (empresa|compania) (trabaja|esta trabajando)\\b',
        '(empresa|compania) (donde|en la que|para la que) (trabaja|esta trabajando)\\b',
      ]
        .map((keyword) => `\\b${keyword}`)
        .join('|'),
    ),
  ],
  [
    'stack',
    /\b(stack|tecnolog|technolog|tech\b|framework|linguagg|lenguaje|programming|programmazione|programacion|strument|tools?\b|herramient|competenz|skill|habilidad)/,
  ],
  [
    'experience',
    /\b(esperienz|experienc|experiencia|lavorat|carrier|career|carrera|ruol|role|puesto|worked|trabajad|curricul|cv\b|background|aziend|compan|empresa)/,
  ],
  ['projects', /\b(progett|project|proyect|portfolio|portafolio|realizzat|built|construid|case stud)/],
  [
    'education',
    /\b(formazion|education|formacion|studi|study|studie|estudi|diplom|laure|degree|titulo|scuol|school|escuela|cors[oi]\b|course|curso|universit|certificat|certificaz|certificad|ifts)/,
  ],
  [
    'contacts',
    /\b(contatt|contact|contacto|email|e-mail|mail\b|correo|linkedin|github|scriver|reach|get in touch|escribir|sito\b|website|sitio)/,
  ],
];

export function detectTopic(question: string): DemoTopic {
  const text = normalize(question);
  return TOPIC_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'fallback';
}

/**
 * Common short words per language; the language with most hits wins, English on
 * ties. Words that exist in both Italian and Spanish (cerca, con, del, ha, una)
 * are listed in both: they tell the question is not English, without tipping
 * the balance between the two. When only shared words match, Italian wins.
 */
const LANGUAGE_MARKERS: Record<DemoLanguage, RegExp> = {
  it: /\b(che|chi|cosa|quali?|quanto|come|dove|perche|lei|sono|della|delle|degli|dei|del|una|nel|nella|con|per|ha|hai|sta|cerca|cercando|lavoro|lavora|lavorando|lavorato|azienda|aziende|guadagna|puoi|parlami|dimmi|ciao|esperienza|progetti|formazione|contatti|stipendio|tecnologie)\b/g,
  en: /\b(what|which|who|how|where|why|does|did|do|she|her|the|is|are|has|have|with|about|tell|me|can|you|hi|hello|experience|projects|education|contact|salary|work)\b/g,
  es: /\b(que|cual|cuales|quien|como|donde|por|ella|sus|tiene|esta|busca|buscando|trabajo|trabaja|trabajando|trabajado|empresa|empresas|gana|cerca|con|ha|del|los|las|una|hola|puedes|dime|cuentame|experiencia|proyectos|formacion|contacto|sueldo|tecnologias)\b/g,
};

export function detectLanguage(question: string): DemoLanguage {
  // ¿ ¡ ñ only exist in Spanish.
  if (/[¿¡ñ]/i.test(question)) return 'es';
  const text = normalize(question);
  const score = (language: DemoLanguage) => text.match(LANGUAGE_MARKERS[language])?.length ?? 0;
  const [it, en, es] = [score('it'), score('en'), score('es')];
  if (it > en && it >= es) return 'it';
  if (es > en && es > it) return 'es';
  return 'en';
}

/* ---------- Answer templates ---------- */

const TEXT = {
  it: {
    stackIntro: 'Lo stack di Valentina',
    stackGroups: { frontend: 'front-end', backend: 'back-end', tools: 'strumenti', ai: 'AI' },
    experienceIntro: 'Le sue esperienze',
    at: 'presso',
    projectsIntro: 'Alcuni dei suoi progetti',
    educationIntro: 'La sua formazione',
    contactsIntro: 'Puoi contattare Valentina qui',
    // Italian needs the articulated preposition ("sulla", "sui"…), so it is part of each phrase.
    missing: {
      employer: 'sul suo lavoro attuale',
      stack: 'sul suo stack tecnologico',
      experience: 'sulle sue esperienze',
      projects: 'sui suoi progetti',
      education: 'sulla sua formazione',
      contacts: 'sui suoi contatti',
    },
    noData: (what: string) => `Il profilo non contiene ancora informazioni ${what}.`,
    contactHint: (contacts: string) => `Puoi chiedere direttamente a Valentina: ${contacts}.`,
    cut: {
      experience: (shown: number, total: number) => `Sono ${shown} delle ${total} esperienze nel profilo.`,
      projects: (shown: number, total: number) => `Sono ${shown} dei ${total} progetti nel profilo.`,
    },
    refusal:
      'Qui rispondo solo a domande sul profilo professionale di Valentina. Puoi chiedermi del suo stack, della sua esperienza, dei suoi progetti o della sua formazione.',
    fallback:
      'Posso rispondere su stack, esperienza, progetti, formazione e contatti di Valentina. Prova a chiedermi, per esempio: "Con quali tecnologie lavora?"',
    fallbackLead: 'In questa demo rispondo a domande su stack, esperienza, progetti, formazione e contatti.',
    worksAs: (name: string, role: string, organization: string) =>
      `In breve: ${name} lavora come ${role} presso ${organization}.`,
    currentJob: (name: string, job: string) => `${name} lavora come ${job}.`,
    fallbackTry: 'Prova, per esempio: "Con quali tecnologie lavora?" oppure "Che progetti ha realizzato?"',
  },
  en: {
    stackIntro: "Valentina's stack",
    stackGroups: { frontend: 'front end', backend: 'back end', tools: 'tools', ai: 'AI' },
    experienceIntro: 'Her experience',
    at: 'at',
    projectsIntro: 'Some of her projects',
    educationIntro: 'Her education',
    contactsIntro: 'You can reach Valentina here',
    missing: {
      employer: 'her current job',
      stack: 'her tech stack',
      experience: 'her experience',
      projects: 'her projects',
      education: 'her education',
      contacts: 'her contacts',
    },
    noData: (what: string) => `The profile doesn't include ${what} yet.`,
    contactHint: (contacts: string) => `You can ask Valentina directly: ${contacts}.`,
    cut: {
      experience: (shown: number, total: number) => `These are ${shown} of the ${total} positions in the profile.`,
      projects: (shown: number, total: number) => `These are ${shown} of the ${total} projects in the profile.`,
    },
    refusal:
      "I only answer questions about Valentina's professional profile here. You can ask me about her stack, experience, projects or education.",
    fallback:
      'I can answer questions about Valentina\'s stack, experience, projects, education and contacts. Try asking, for example: "What technologies does she work with?"',
    fallbackLead: 'In this demo I answer questions about her stack, experience, projects, education and contacts.',
    worksAs: (name: string, role: string, organization: string) =>
      `In short: ${name} works as ${role} at ${organization}.`,
    currentJob: (name: string, job: string) => `${name} works as ${job}.`,
    fallbackTry: 'Try, for example: "What technologies does she work with?" or "What projects has she built?"',
  },
  es: {
    stackIntro: 'El stack de Valentina',
    stackGroups: { frontend: 'front-end', backend: 'back-end', tools: 'herramientas', ai: 'IA' },
    experienceIntro: 'Su experiencia',
    at: 'en',
    projectsIntro: 'Algunos de sus proyectos',
    educationIntro: 'Su formación',
    contactsIntro: 'Puedes contactar con Valentina aquí',
    missing: {
      employer: 'su trabajo actual',
      stack: 'su stack tecnológico',
      experience: 'su experiencia',
      projects: 'sus proyectos',
      education: 'su formación',
      contacts: 'sus contactos',
    },
    noData: (what: string) => `El perfil todavía no incluye información sobre ${what}.`,
    contactHint: (contacts: string) => `Puedes preguntarle directamente a Valentina: ${contacts}.`,
    cut: {
      experience: (shown: number, total: number) => `Son ${shown} de las ${total} experiencias del perfil.`,
      projects: (shown: number, total: number) => `Son ${shown} de los ${total} proyectos del perfil.`,
    },
    refusal:
      'Aquí solo respondo a preguntas sobre el perfil profesional de Valentina. Puedes preguntarme por su stack, su experiencia, sus proyectos o su formación.',
    fallback:
      'Puedo responder sobre el stack, la experiencia, los proyectos, la formación y los contactos de Valentina. Prueba a preguntarme, por ejemplo: "¿Con qué tecnologías trabaja?"',
    fallbackLead: 'En esta demo respondo a preguntas sobre su stack, experiencia, proyectos, formación y contactos.',
    worksAs: (name: string, role: string, organization: string) =>
      `En resumen: ${name} trabaja como ${role} en ${organization}.`,
    currentJob: (name: string, job: string) => `${name} trabaja como ${job}.`,
    fallbackTry: 'Prueba, por ejemplo: "¿Con qué tecnologías trabaja?" o "¿Qué proyectos ha realizado?"',
  },
} as const;

/** At most this many jobs or projects, to keep replies short; the reply says when some are left out. */
const MAX_ITEMS = 3;

const present = (value: string | undefined): value is string => typeof value === 'string' && value.trim() !== '';

function contactList(profile: PlainProfile): string {
  const { email, website, linkedin, github } = profile.contacts;
  return [
    present(email) ? `email ${email}` : '',
    present(linkedin) ? `LinkedIn ${linkedin}` : '',
    present(github) ? `GitHub ${github}` : '',
    present(website) ? website : '',
  ]
    .filter(present)
    .join(', ');
}

function withPeriod(text: string, period: string): string {
  return present(period) ? `${text} (${period})` : text;
}

function stackAnswer(profile: PlainProfile, t: (typeof TEXT)[DemoLanguage]): string | null {
  const groups = (Object.keys(t.stackGroups) as Array<keyof PlainProfile['stack']>)
    .map((group) => ({ label: t.stackGroups[group], items: profile.stack[group].filter(present) }))
    .filter(({ items }) => items.length > 0)
    .map(({ label, items }) => `${label}: ${items.join(', ')}`);
  return groups.length > 0 ? `${t.stackIntro}: ${groups.join('; ')}.` : null;
}

function experienceAnswer(profile: PlainProfile, t: (typeof TEXT)[DemoLanguage]): string | null {
  const entries = profile.experience.filter((entry) => present(entry.role) || present(entry.organization));
  const items = entries
    .slice(0, MAX_ITEMS)
    .map((entry) => {
      const label =
        present(entry.role) && present(entry.organization)
          ? `${entry.role} ${t.at} ${entry.organization}`
          : present(entry.role)
            ? entry.role
            : entry.organization;
      return withPeriod(label, entry.period);
    });
  if (items.length === 0) return null;

  const latest = profile.experience.find((entry) => present(entry.description))?.description.trim();
  const cut = entries.length > items.length ? ` ${t.cut.experience(items.length, entries.length)}` : '';
  return `${t.experienceIntro}: ${items.join('; ')}.${cut}${latest ? ` ${latest}` : ''}`;
}

function projectsAnswer(profile: PlainProfile, t: (typeof TEXT)[DemoLanguage]): string | null {
  const entries = profile.projects.filter((project) => present(project.title));
  const items = entries
    .slice(0, MAX_ITEMS)
    .map((project) => (present(project.description) ? `${project.title}: ${project.description.trim()}` : project.title));
  if (items.length === 0) return null;
  const cut = entries.length > items.length ? ` ${t.cut.projects(items.length, entries.length)}` : '';
  return `${t.projectsIntro}. ${items.join(' ')}${cut}`;
}

/**
 * A question the demo can't place: rather than only listing topics, say in two lines who
 * she is and what she does now (both from the profile), then suggest questions that work.
 * With no current role in the profile, the plain topic list.
 */
function fallbackAnswer(profile: PlainProfile, t: (typeof TEXT)[DemoLanguage]): string {
  const current = profile.experience.find((entry) => present(entry.role) && present(entry.organization));
  if (!present(profile.basics.name) || !current) return t.fallback;
  const firstSentence = present(current.description) ? current.description.trim().split(/(?<=\.)\s+/)[0] : '';
  return [
    t.fallbackLead,
    t.worksAs(profile.basics.name, current.role, current.organization),
    firstSentence,
    t.fallbackTry,
  ]
    .filter(present)
    .join(' ');
}

/** Where she works now: the first position with a role and a company, as the profile words them. */
function employerAnswer(profile: PlainProfile, t: (typeof TEXT)[DemoLanguage]): string | null {
  const current = profile.experience.find((entry) => present(entry.role) && present(entry.organization));
  if (!current) return null;
  const job = withPeriod(`${current.role} ${t.at} ${current.organization}`, current.period);
  return t.currentJob(present(profile.basics.name) ? profile.basics.name : 'Valentina', job);
}

/** Always the full list: a partial one would read as her complete education. */
function educationAnswer(profile: PlainProfile, t: (typeof TEXT)[DemoLanguage]): string | null {
  const items = profile.education
    .filter((entry) => present(entry.degree) || present(entry.institution))
    .map((entry) => {
      const label =
        present(entry.degree) && present(entry.institution)
          ? `${entry.degree}, ${entry.institution}`
          : present(entry.degree)
            ? entry.degree
            : entry.institution;
      return withPeriod(label, entry.period);
    });
  return items.length > 0 ? `${t.educationIntro}: ${items.join('; ')}.` : null;
}

export function buildDemoAnswer(question: string, source: Profile): string {
  const language = detectLanguage(question);
  const profile = localizeProfile(source, language);
  const t = TEXT[language];
  const topic = detectTopic(question);
  const contacts = contactList(profile);

  switch (topic) {
    case 'refusal':
      // Out of scope: just point back to the topics the bot covers.
      return t.refusal;
    case 'fallback':
      return fallbackAnswer(profile, t);
    case 'contacts':
      return contacts ? `${t.contactsIntro}: ${contacts}.` : t.noData(t.missing.contacts);
  }

  const builders = {
    employer: employerAnswer,
    stack: stackAnswer,
    experience: experienceAnswer,
    projects: projectsAnswer,
    education: educationAnswer,
  };
  const answer = builders[topic](profile, t);
  if (answer) return answer;

  // Nothing in the profile: say so, like the live bot, and never fill the gap.
  const noData = t.noData(t.missing[topic]);
  return contacts ? `${noData} ${t.contactHint(contacts)}` : noData;
}
