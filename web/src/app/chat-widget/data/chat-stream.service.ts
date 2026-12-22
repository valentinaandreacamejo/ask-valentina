import { Service } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import type { ChatMessage, ChatStreamEvent } from './chat-stream.models';

/**
 * Sends a conversation to POST /api/chat and streams the answer.
 *
 * Contract of `ask()`:
 * - cold: nothing is sent until someone subscribes, and each subscription is a new request;
 * - emits `start`, then `delta`s, then `done`, then completes;
 * - fails only with `ChatStreamError`;
 * - unsubscribing aborts the request (or the wait before a retry) and emits nothing more;
 * - retries, following CHAT_RETRY, only network errors and 503, and only before the first `delta`.
 */
@Service()
export class ChatStreamService {
  ask(messages: readonly ChatMessage[]): Observable<ChatStreamEvent> {
    return throwError(() => new Error(`Not implemented yet (${messages.length} messages)`));
  }
}
