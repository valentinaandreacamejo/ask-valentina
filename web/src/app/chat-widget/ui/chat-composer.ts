import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import type { ChatTranslate } from '../i18n/chat-translations';
import { CHAT_LIMITS } from '../state/chat-history';

/** The question field, with send and stop. */
@Component({
  selector: 'app-chat-composer',
  templateUrl: './chat-composer.html',
  styleUrl: './chat-composer.scss',
})
export class ChatComposer {
  readonly t = input.required<ChatTranslate>();
  readonly busy = input(false);

  readonly ask = output<string>();
  readonly stop = output<void>();

  protected readonly text = signal('');
  protected readonly maxLength = CHAT_LIMITS.maxMessageChars;
  private readonly field = viewChild.required<ElementRef<HTMLTextAreaElement>>('field');

  focus(): void {
    this.field().nativeElement.focus();
  }

  protected submit(event?: Event): void {
    event?.preventDefault();
    if (!this.text().trim()) return;
    this.ask.emit(this.text());
    this.text.set('');
    // If Enter came before the view saw the text, the binding finds nothing to change.
    this.field().nativeElement.value = '';
  }

  /** Shift + Enter does not arrive here: `keydown.enter` matches the key without modifiers. */
  protected onEnter(event: Event): void {
    // While composing (accents, Asian keyboards) Enter confirms the character.
    if (!(event as KeyboardEvent).isComposing) this.submit(event);
  }

  protected onStop(): void {
    this.stop.emit();
    // The stop button is about to disappear: don't lose the keyboard position.
    this.focus();
  }
}
