import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import type { ChatTranslate } from '../i18n/chat-translations';
import type { ChatExchange } from '../state/chat.store';
import { linkify } from './linkify';

/** How close to the bottom still counts as "following" the answer, in pixels. */
const FOLLOW_MARGIN = 48;

/** The scrolling area: exchanges, error, or the suggested questions when empty. */
@Component({
  selector: 'app-chat-conversation',
  templateUrl: './chat-conversation.html',
  styleUrl: './chat-conversation.scss',
  host: {
    role: 'region',
    // Focusable, so the keyboard can scroll it.
    tabindex: '0',
    '[attr.aria-label]': "t()('conversationLabel')",
    '(scroll)': 'onScroll()',
  },
})
export class ChatConversation {
  readonly t = input.required<ChatTranslate>();
  readonly exchanges = input.required<readonly ChatExchange[]>();
  readonly errorText = input<string | null>(null);
  readonly canRetry = input(false);

  readonly ask = output<string>();
  readonly retry = output<void>();

  protected readonly suggestions = computed(() => {
    const t = this.t();
    return [t('suggestion1'), t('suggestion2'), t('suggestion3'), t('suggestion4')];
  });
  protected readonly items = computed(() =>
    this.exchanges().map((exchange) => ({ ...exchange, parts: linkify(exchange.answer) })),
  );

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private following = true;
  private exchangeCount = 0;

  constructor() {
    // Follows the answer while it grows, unless the visitor scrolled up to read.
    afterRenderEffect(() => {
      const count = this.exchanges().length;
      this.errorText();
      if (count !== this.exchangeCount) this.following = true;
      this.exchangeCount = count;
      if (this.following && count > 0) this.host.scrollTop = this.host.scrollHeight;
    });
  }

  focus(): void {
    this.host.focus({ preventScroll: true });
  }

  protected onScroll(): void {
    const { scrollHeight, scrollTop, clientHeight } = this.host;
    this.following = scrollHeight - scrollTop - clientHeight < FOLLOW_MARGIN;
  }
}
