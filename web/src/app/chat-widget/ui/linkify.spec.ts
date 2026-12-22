import { linkify } from './linkify';

describe('linkify', () => {
  it('leaves plain text alone', () => {
    expect(linkify('Angular, SCSS e basta.')).toEqual([{ text: 'Angular, SCSS e basta.' }]);
    expect(linkify('')).toEqual([]);
  });

  it('finds emails and https addresses, without the punctuation around them', () => {
    expect(linkify('Email a.b@example.com, sito https://www.example.com/me/. Ciao')).toEqual([
      { text: 'Email ' },
      { text: 'a.b@example.com', href: 'mailto:a.b@example.com' },
      { text: ', sito ' },
      { text: 'https://www.example.com/me/', href: 'https://www.example.com/me/' },
      { text: '. Ciao' },
    ]);
  });

  it('never links other protocols', () => {
    const text = 'javascript:alert(1) http://example.com data:text/html,x';
    expect(linkify(text)).toEqual([{ text }]);
  });
});
