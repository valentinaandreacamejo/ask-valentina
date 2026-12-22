import type { ChatStreamError } from '../data/chat-stream.models';
import type { ChatTranslate } from './chat-translations';

/**
 * What the visitor reads when something fails. The API's own message is not
 * shown: it is in English and written for developers.
 */
export function chatErrorText(error: ChatStreamError, t: ChatTranslate): string {
  if (error.code === 'network_error') return t('errorOffline');
  if (error.code === 'refusal') return t('errorRefusal');
  if (error.kind !== 'http') return t('errorInterrupted');
  if (error.status === 503) return t('errorBusy');
  if (error.status === 429) {
    const minutes = Math.ceil((error.retryAfterSeconds ?? 3_600) / 60);
    return minutes <= 1 ? t('errorRateLimitOne') : t('errorRateLimit', { minutes });
  }
  return t('errorGeneric');
}
