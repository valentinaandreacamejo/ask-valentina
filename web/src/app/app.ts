import { Component, DOCUMENT, effect, inject, signal } from '@angular/core';
import { ChatWidget } from './chat-widget/chat-widget';
import type { ChatLanguage } from './chat-widget/i18n/chat-translations';

/** Playground page: it only hosts the chat widget during development. */
@Component({
  selector: 'app-root',
  imports: [ChatWidget],
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly languages: readonly { code: ChatLanguage; name: string }[] = [
    { code: 'it', name: 'Italiano' },
    { code: 'en', name: 'English' },
    { code: 'es', name: 'Español' },
  ];
  protected readonly lang = signal<ChatLanguage>('it');

  constructor() {
    const document = inject(DOCUMENT);
    effect(() => {
      document.documentElement.lang = this.lang();
    });
  }
}
