export interface TextPart {
  text: string;
  /** Set when the part is a link. */
  href?: string;
}

const LINK = /https:\/\/[^\s<>"]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/**
 * Splits an answer into plain text and links, so the template can render real
 * `<a>` elements without `innerHTML`. Only https and email addresses.
 */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(LINK)) {
    // The punctuation of the sentence is not part of the address.
    const link = match[0].replace(/[.,;:!?)\]]+$/, '');
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: link, href: link.startsWith('https://') ? link : `mailto:${link}` });
    end = match.index + link.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
