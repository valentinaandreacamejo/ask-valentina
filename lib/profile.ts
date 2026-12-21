/**
 * Shape of data/profile.json: the only source of facts the chatbot may use.
 *
 * The profile holds only public professional information; anything else is
 * out of scope.
 * Empty strings and empty arrays mean "not provided".
 */
export interface Profile {
  meta: {
    /** ISO date (YYYY-MM-DD) of the last content update. */
    lastUpdated: string;
  };
  basics: {
    name: string;
    role: string;
    summary: string;
    location: string;
  };
  stack: {
    frontend: string[];
    backend: string[];
    tools: string[];
    ai: string[];
  };
  experience: Array<{
    /** Company name or a generic label (e.g. "Software house, Parma"). */
    organization: string;
    role: string;
    period: string;
    description: string;
    highlights: string[];
    tags: string[];
  }>;
  projects: Array<{
    title: string;
    description: string;
    role: string;
    tags: string[];
    liveUrl: string;
    repoUrl: string;
  }>;
  education: Array<{
    institution: string;
    degree: string;
    period: string;
    description: string;
  }>;
  languages: Array<{
    language: string;
    level: string;
  }>;
  /** Public contacts only. */
  contacts: {
    email: string;
    website: string;
    linkedin: string;
    github: string;
  };
}
