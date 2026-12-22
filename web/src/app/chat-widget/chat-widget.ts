import { Component, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { chatErrorText } from './i18n/chat-error-text';
import { chatTranslator, type ChatLanguage } from './i18n/chat-translations';
import { ChatStore } from './state/chat.store';
import { ChatComposer } from './ui/chat-composer';
import { ChatConversation } from './ui/chat-conversation';

/** Same value as $small-screen in ui/_tokens.scss. */
const SMALL_SCREEN = '(max-width: 639px)';

/**
 * The chat: a button that opens a panel. The host page only has to provide
 * CHAT_API_URL and, if it has a language switch, bind `lang`.
 */
@Component({
  selector: 'app-chat-widget',
  imports: [ChatConversation, ChatComposer],
  providers: [ChatStore],
  templateUrl: './chat-widget.html',
  styleUrl: './chat-widget.scss',
})
export class ChatWidget {
  readonly lang = input<ChatLanguage>('en');

  protected readonly store = inject(ChatStore);
  protected readonly t = computed(() => chatTranslator(this.lang()));
  protected readonly isOpen = signal(false);

  protected readonly errorText = computed(() => {
    const error = this.store.error();
    return error && chatErrorText(error, this.t());
  });

  /**
   * What screen readers announce. The answer is read once, when it is complete:
   * announcing every piece as it arrives would interrupt itself continuously.
   */
  protected readonly announcement = computed(() => {
    const last = this.store.last();
    const t = this.t();
    switch (last?.status) {
      case 'waiting':
      case 'streaming':
        return t('waiting');
      case 'done':
        return `${t('bot')} ${last.answer}`;
      case 'stopped':
        return t('stopped');
      default:
        return ''; // Errors have their own alert.
    }
  });

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly launcher = viewChild.required<ElementRef<HTMLButtonElement>>('launcher');
  private readonly conversation = viewChild.required(ChatConversation);
  private readonly composer = viewChild.required(ChatComposer);

  protected toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  protected open(): void {
    const dialog = this.dialog().nativeElement;
    // On a phone the panel covers the page, so the page behind must be inert: showModal
    // does that. On larger screens the visitor can keep using the page.
    if (this.isSmallScreen()) dialog.showModal();
    else dialog.show();
    this.isOpen.set(true);
    this.focusPanel();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Fired by the browser for every way of closing, the Esc of a modal included. */
  protected onClosed(): void {
    this.isOpen.set(false);
    this.launcher().nativeElement.focus();
  }

  protected onEscape(event: Event): void {
    // A non-modal dialog does not close on Esc by itself.
    event.preventDefault();
    this.close();
  }

  protected askSuggestion(question: string): void {
    this.store.ask(question);
    // The suggestion just clicked disappears, and the focus with it.
    this.focusPanel();
  }

  protected retry(): void {
    this.store.retry();
    this.focusPanel();
  }

  private focusPanel(): void {
    // On a phone, focusing the field would open the keyboard over the conversation.
    if (this.isSmallScreen()) this.conversation().focus();
    else this.composer().focus();
  }

  private isSmallScreen(): boolean {
    return window.matchMedia(SMALL_SCREEN).matches;
  }
}
