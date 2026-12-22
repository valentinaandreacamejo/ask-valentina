import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { CHAT_API_URL } from './chat-widget/data/chat-stream.config';

describe('App', () => {
  it('renders the playground title', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: CHAT_API_URL, useValue: 'https://api.example.com/api/chat' }],
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Ask Valentina');
  });
});
