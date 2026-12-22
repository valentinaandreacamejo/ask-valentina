import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { CHAT_API_URL } from './chat-widget/data/chat-stream.config';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // The API started with `npm run start:local` in the repository root.
    { provide: CHAT_API_URL, useValue: 'http://localhost:3000/api/chat' },
  ],
};
