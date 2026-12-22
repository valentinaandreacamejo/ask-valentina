import { TestBed } from '@angular/core/testing';
import { ChatStreamError } from './data/chat-stream.models';
import { ChatStreamService } from './data/chat-stream.service';
import type { ChatLanguage } from './i18n/chat-translations';
import { ChatWidget } from './chat-widget';
import { FakeChatStream } from './testing/fake-chat-stream';

async function setup({ lang = 'en' as ChatLanguage, smallScreen = false } = {}) {
  vi.stubGlobal('matchMedia', () => ({ matches: smallScreen }));
  const api = new FakeChatStream();
  TestBed.configureTestingModule({ providers: [{ provide: ChatStreamService, useValue: api }] });
  const fixture = TestBed.createComponent(ChatWidget);
  fixture.componentRef.setInput('lang', lang);
  const root = fixture.nativeElement as HTMLElement;
  document.body.append(root); // Focus only works on elements that are in the page.
  await fixture.whenStable();

  const get = <T extends HTMLElement>(selector: string): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Not found: ${selector}`);
    return element;
  };
  const click = async (selector: string) => {
    get(selector).click();
    await fixture.whenStable();
  };
  const field = () => get<HTMLTextAreaElement>('textarea');
  const type = async (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const press = async (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    document.activeElement!.dispatchEvent(event);
    await fixture.whenStable();
  };
  return { api, fixture, root, get, click, field, type, press };
}

describe('ChatWidget', () => {
  // jsdom has no layout: give <dialog> the little behaviour the widget relies on.
  beforeEach(() => {
    const open = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.show = vi.fn(open);
    HTMLDialogElement.prototype.showModal = vi.fn(open);
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('opens next to the page, moves the focus to the field, and Esc gives it back', async () => {
    const { get, click, field, press } = await setup();
    expect(get('.launcher').getAttribute('aria-expanded')).toBe('false');

    await click('.launcher');
    expect(HTMLDialogElement.prototype.show).toHaveBeenCalled();
    expect(get('.launcher').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(field());

    await press('Escape');
    expect(get('dialog').hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(get('.launcher'));
  });

  it('on a small screen is modal and does not open the keyboard', async () => {
    const { get, click } = await setup({ smallScreen: true });
    await click('.launcher');
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
    expect(document.activeElement).toBe(get('app-chat-conversation'));
  });

  it('asks a suggested question and shows the answer', async () => {
    const { api, fixture, root, get, click, field } = await setup({ lang: 'it' });
    await click('.launcher');
    expect(root.querySelectorAll('.suggestion')).toHaveLength(4);

    await click('.suggestion');
    expect(api.requests[0]?.messages).toEqual([
      { role: 'user', content: 'Con quali tecnologie lavora?' },
    ]);
    expect(root.querySelector('.suggestion')).toBeNull();
    expect(root.querySelector('.waiting')).not.toBeNull();
    expect(document.activeElement).toBe(field());

    api.answer(0, 'Angular.');
    await fixture.whenStable();
    expect(get('.answer').textContent).toContain('Angular.');
  });

  it('empties the field even when Enter comes before the view has seen the text', async () => {
    const { api, click, field, press } = await setup();
    await click('.launcher');
    field().value = 'Stack?';
    field().dispatchEvent(new Event('input'));
    // No waiting here: text and Enter in the same instant.
    await press('Enter');
    expect(api.requests).toHaveLength(1);
    expect(field().value).toBe('');
  });

  it('Enter sends and empties the field; Shift + Enter and composing do not send', async () => {
    const { api, click, field, type, press } = await setup();
    await click('.launcher');
    await type('Hello');
    await press('Enter', { shiftKey: true });
    await press('Enter', { isComposing: true });
    expect(api.requests).toHaveLength(0);

    await press('Enter');
    expect(api.requests).toHaveLength(1);
    expect(field().value).toBe('');
    await press('Enter');
    expect(api.requests).toHaveLength(1);
  });

  it('shows the stop button only while answering, and keeps the partial text', async () => {
    const { api, fixture, root, get, click, field, type, press } = await setup();
    await click('.launcher');
    expect(root.querySelector('.composer__stop')).toBeNull();
    await type('Hello');
    await press('Enter');
    api.requests[0]!.events.next({ type: 'delta', text: 'Half an' });
    await fixture.whenStable();

    await click('.composer__stop');
    expect(api.requests[0]?.cancelled).toBe(true);
    expect(get('.answer').textContent).toContain('Half an');
    expect(get('.note').textContent).toBe('Stopped');
    expect(root.querySelector('.composer__stop')).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it('announces the answer once, when it is complete', async () => {
    const { api, fixture, get, click, type, press } = await setup();
    await click('.launcher');
    await type('Hello');
    await press('Enter');
    const status = get('[role=status]');
    const { events } = api.requests[0]!;

    expect(status.textContent).toBe('Writing an answer');
    events.next({ type: 'delta', text: 'One ' });
    await fixture.whenStable();
    expect(status.textContent).toBe('Writing an answer');
    events.next({ type: 'delta', text: 'two' });
    events.next({ type: 'done', truncated: false });
    await fixture.whenStable();
    expect(status.textContent).toBe('Answer: One two');
  });

  it('shows the demo label only when the server says so', async () => {
    const { api, fixture, root, get, click, type, press } = await setup();
    await click('.launcher');
    expect(root.querySelector('.header__demo')).toBeNull();
    await type('Hello');
    await press('Enter');
    api.requests[0]!.events.next({ type: 'start', mode: 'demo' });
    await fixture.whenStable();
    expect(get('.header__demo').textContent).toContain('Scripted answers');
  });

  it('shows errors in an alert, and retries', async () => {
    const { api, fixture, root, get, click, type, press } = await setup();
    await click('.launcher');
    await type('Hello');
    await press('Enter');
    api.requests[0]!.events.error(new ChatStreamError({ kind: 'network', code: 'network_error' }));
    await fixture.whenStable();
    expect(get('[role=alert]').textContent).toContain("can't reach the server");

    await click('.error__retry');
    api.answer(1, 'Here I am');
    await fixture.whenStable();
    expect(root.querySelector('.error')).toBeNull();
    expect(root.querySelectorAll('.exchange')).toHaveLength(1);
    expect(get('.answer').textContent).toContain('Here I am');
  });

  it('after a 429 says how long to wait and offers no retry', async () => {
    const { api, fixture, root, get, click, type, press } = await setup({ lang: 'es' });
    await click('.launcher');
    await type('Hola');
    await press('Enter');
    api.requests[0]!.events.error(
      new ChatStreamError({
        kind: 'http',
        status: 429,
        code: 'rate_limited',
        retryAfterSeconds: 600,
      }),
    );
    await fixture.whenStable();
    expect(get('[role=alert]').textContent).toContain('10 minutos');
    expect(root.querySelector('.error__retry')).toBeNull();
  });

  it('follows the language of the page', async () => {
    const { fixture, get } = await setup({ lang: 'it' });
    expect(get('.launcher').textContent).toContain('Chiedi di Valentina');
    fixture.componentRef.setInput('lang', 'es');
    await fixture.whenStable();
    expect(get('.launcher').textContent).toContain('Pregunta sobre Valentina');
  });
});
