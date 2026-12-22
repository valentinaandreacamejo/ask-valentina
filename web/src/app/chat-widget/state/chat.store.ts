import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { EMPTY, catchError, pipe, switchMap, tap } from 'rxjs';
import {
  ChatStreamError,
  type ChatMessage,
  type ChatMode,
  type ChatStreamEvent,
} from '../data/chat-stream.models';
import { ChatStreamService } from '../data/chat-stream.service';
import { buildHistory } from './chat-history';

export type ExchangeStatus = 'waiting' | 'streaming' | 'done' | 'stopped' | 'failed';

/** A question and its answer. Keeping them together makes "only complete exchanges" easy. */
export interface ChatExchange {
  id: number;
  question: string;
  answer: string;
  status: ExchangeStatus;
}

interface ChatState {
  exchanges: ChatExchange[];
  error: ChatStreamError | null;
  /** Unknown until the first answer: it comes from a response header. */
  mode: ChatMode | null;
}

const initialState: ChatState = { exchanges: [], error: null, mode: null };

/** Asking and stopping share one stream, so `switchMap` cancels in both cases. */
type Command = { type: 'ask'; messages: readonly ChatMessage[] } | { type: 'stop' };

const isPending = (exchange: ChatExchange | undefined): boolean =>
  exchange?.status === 'waiting' || exchange?.status === 'streaming';

/** Changes the latest exchange, the only one that can still be in progress. */
const updateLast =
  (change: (last: ChatExchange) => Partial<ChatExchange>) =>
  ({ exchanges }: ChatState): Partial<ChatState> => ({
    exchanges: exchanges.map((exchange, index) =>
      index === exchanges.length - 1 ? { ...exchange, ...change(exchange) } : exchange,
    ),
  });

/** Provided by the widget, so closing the page section also aborts the request. */
export const ChatStore = signalStore(
  withState(initialState),
  withProps(() => ({ _chat: inject(ChatStreamService) })),
  withComputed(({ exchanges, error }) => ({
    last: computed(() => exchanges().at(-1)),
    busy: computed(() => isPending(exchanges().at(-1))),
    canRetry: computed(() => {
      const current = error();
      if (!current) return false;
      // Asking again helps with temporary failures, not with a limit or a rejected question.
      if (current.kind === 'http') return (current.status ?? 0) >= 500;
      return current.code !== 'refusal';
    }),
  })),
  withMethods((store) => {
    const onEvent = (event: ChatStreamEvent) => {
      switch (event.type) {
        case 'start':
          patchState(store, { mode: event.mode });
          break;
        case 'delta':
          patchState(
            store,
            updateLast((last) => ({ status: 'streaming', answer: last.answer + event.text })),
          );
          break;
        case 'done':
          patchState(
            store,
            updateLast(() => ({ status: 'done' })),
          );
          break;
      }
    };

    const run = rxMethod<Command>(
      pipe(
        switchMap((command) =>
          command.type === 'stop'
            ? EMPTY
            : store._chat.ask(command.messages).pipe(
                tap(onEvent),
                // Inside switchMap: outside, the first error would end the chat for good.
                catchError((error: ChatStreamError) => {
                  patchState(
                    store,
                    { error },
                    updateLast(() => ({ status: 'failed' })),
                  );
                  return EMPTY;
                }),
              ),
        ),
      ),
    );

    const markStopped = () => {
      if (store.busy()) {
        patchState(
          store,
          updateLast(() => ({ status: 'stopped' })),
        );
      }
    };

    const ask = (text: string) => {
      const question = text.trim();
      if (!question) return;

      markStopped();
      const messages = buildHistory(store.exchanges(), question);
      patchState(store, ({ exchanges }) => ({
        error: null,
        exchanges: [
          ...exchanges,
          { id: (exchanges.at(-1)?.id ?? 0) + 1, question, answer: '', status: 'waiting' as const },
        ],
      }));
      run({ type: 'ask', messages });
    };

    return {
      /** Asks a question. If an answer is still arriving, it is cancelled. */
      ask,
      /** Stops the current answer and keeps the text that has arrived. */
      stop: () => {
        markStopped();
        run({ type: 'stop' });
      },
      /** Asks the failed question again, in place of the failed exchange. */
      retry: () => {
        const failed = store.last();
        if (failed?.status !== 'failed') return;
        patchState(store, ({ exchanges }) => ({ exchanges: exchanges.slice(0, -1) }));
        ask(failed.question);
      },
    };
  }),
);
