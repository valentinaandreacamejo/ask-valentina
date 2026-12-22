export type ProfileLanguage = 'it' | 'en' | 'es';

export type LocalizedText = Record<ProfileLanguage, string>;

/**
 * Shape of data/profile.json: the only source of facts the chatbot may use.
 *
 * The profile holds only public professional information; anything else is
 * out of scope.
 * Empty strings and empty arrays mean "not provided".
 *
 * `Text` is what can change with the language. In the file it is either a plain
 * string (the same in every language) or one text per language.
 */
export interface ProfileOf<Text> {
  meta: {
    /** ISO date (YYYY-MM-DD) of the last content update. */
    lastUpdated: string;
  };
  basics: {
    name: string;
    role: Text;
    summary: Text;
    location: Text;
  };
  stack: {
    frontend: Text[];
    backend: Text[];
    tools: Text[];
    ai: Text[];
  };
  experience: Array<{
    /** Company name or a generic label (e.g. "Software house, Parma"). */
    organization: Text;
    role: Text;
    period: Text;
    description: Text;
    highlights: Text[];
    tags: string[];
  }>;
  projects: Array<{
    title: string;
    description: Text;
    role: Text;
    tags: string[];
    liveUrl: string;
    repoUrl: string;
  }>;
  education: Array<{
    institution: Text;
    degree: Text;
    period: Text;
    description: Text;
  }>;
  languages: Array<{
    language: Text;
    level: Text;
  }>;
  /** Public contacts only. */
  contacts: {
    email: string;
    website: string;
    linkedin: string;
    github: string;
  };
}

/** The profile as written in data/profile.json. */
export type Profile = ProfileOf<string | LocalizedText>;

/** The profile in one language, ready to be shown. */
export type PlainProfile = ProfileOf<string>;

export function localizeProfile(profile: Profile, language: ProfileLanguage): PlainProfile {
  return pickLanguage(profile, language) as PlainProfile;
}

/** Copies a JSON value, replacing every { it, en, es } with the text in one language. */
function pickLanguage(value: unknown, language: ProfileLanguage): unknown {
  if (Array.isArray(value)) return value.map((item) => pickLanguage(item, language));
  if (typeof value !== 'object' || value === null) return value;
  if (isLocalizedText(value)) return value[language];
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, pickLanguage(item, language)]));
}

function isLocalizedText(value: object): value is LocalizedText {
  return 'it' in value && 'en' in value && 'es' in value;
}
