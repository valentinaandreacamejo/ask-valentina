import { Observable, Subject } from 'rxjs';
import type { ChatMessage, ChatStreamEvent } from '../data/chat-stream.models';

/** Stands in for the service: each question gets a Subject the test drives by hand. */
export class FakeChatStream {
  readonly requests: {
    messages: readonly ChatMessage[];
    events: Subject<ChatStreamEvent>;
    cancelled: boolean;
  }[] = [];

  ask(messages: readonly ChatMessage[]): Observable<ChatStreamEvent> {
    return new Observable((subscriber) => {
      const request = { messages, events: new Subject<ChatStreamEvent>(), cancelled: false };
      this.requests.push(request);
      let finished = false;
      request.events.subscribe({
        error: () => (finished = true),
        complete: () => (finished = true),
      });
      request.events.subscribe(subscriber);
      return () => {
        request.cancelled = !finished;
      };
    });
  }

  answer(index: number, text: string): void {
    const { events } = this.requests[index]!;
    events.next({ type: 'start', mode: 'demo' });
    events.next({ type: 'delta', text });
    events.next({ type: 'done', truncated: false });
    events.complete();
  }
}
