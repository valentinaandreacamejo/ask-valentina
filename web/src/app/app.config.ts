import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { CHAT_API_URL } from './chat-widget/data/chat-stream.config';

/** Replaced at build time (`define` in angular.json): the local API, or the fake one in e2e tests. */
declare const API_URL: string;

export const appConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners(), { provide: CHAT_API_URL, useValue: API_URL }],
};
