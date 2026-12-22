export type ChatLanguage = 'it' | 'en' | 'es';

const en = {
  open: "Ask about Valentina's work",
  title: 'Ask Valentina',
  close: 'Close chat',
  demo: 'Demo',
  demoHint: 'Scripted answers, no AI involved',
  intro: "I answer questions about Valentina's professional profile. Pick one or write your own.",
  suggestionsLabel: 'Suggested questions',
  suggestion1: 'What technologies does she work with?',
  suggestion2: 'Tell me about her experience',
  suggestion3: 'Show me some projects',
  suggestion4: 'How can I contact her?',
  conversationLabel: 'Conversation',
  you: 'You asked:',
  bot: 'Answer:',
  inputLabel: 'Your question',
  placeholder: 'Write a question',
  inputHint: 'Enter sends, Shift + Enter adds a line',
  send: 'Send',
  stop: 'Stop',
  waiting: 'Writing an answer',
  stopped: 'Stopped',
  incomplete: 'Incomplete answer',
  newTab: '(opens in a new tab)',
  retry: 'Try again',
  errorOffline: "I can't reach the server. Check your connection and try again.",
  errorInterrupted: 'The answer was cut off. You can ask again.',
  errorBusy: 'Too many people are asking right now. Try again in a minute.',
  errorRateLimitOne: 'You have reached the question limit. Try again in about a minute.',
  errorRateLimit: 'You have reached the question limit. Try again in about {minutes} minutes.',
  errorRefusal: "I can't answer this one. Ask me about Valentina's work instead.",
  errorGeneric: 'Something went wrong on our side. Try again shortly.',
};

export type ChatTranslationKey = keyof typeof en;
/** `Record` makes the compiler flag a key missing from any language. */
type Dictionary = Record<ChatTranslationKey, string>;

const it: Dictionary = {
  open: 'Chiedi del lavoro di Valentina',
  title: 'Ask Valentina',
  close: 'Chiudi la chat',
  demo: 'Demo',
  demoHint: 'Risposte già scritte, senza AI',
  intro: 'Rispondo a domande sul profilo professionale di Valentina. Scegline una o scrivi la tua.',
  suggestionsLabel: 'Domande suggerite',
  suggestion1: 'Con quali tecnologie lavora?',
  suggestion2: 'Che esperienza ha?',
  suggestion3: 'Quali progetti ha fatto?',
  suggestion4: 'Come posso contattarla?',
  conversationLabel: 'Conversazione',
  you: 'Hai chiesto:',
  bot: 'Risposta:',
  inputLabel: 'La tua domanda',
  placeholder: 'Scrivi una domanda',
  inputHint: 'Invio per inviare, Maiusc + Invio per andare a capo',
  send: 'Invia',
  stop: 'Ferma',
  waiting: 'Sto scrivendo la risposta',
  stopped: 'Interrotta',
  incomplete: 'Risposta incompleta',
  newTab: '(si apre in una nuova scheda)',
  retry: 'Riprova',
  errorOffline: 'Non riesco a raggiungere il server. Controlla la connessione e riprova.',
  errorInterrupted: 'La risposta si è interrotta. Puoi rifare la domanda.',
  errorBusy: 'In questo momento ci sono troppe richieste. Riprova tra un minuto.',
  errorRateLimitOne: 'Hai raggiunto il limite di domande. Riprova tra circa un minuto.',
  errorRateLimit: 'Hai raggiunto il limite di domande. Riprova tra circa {minutes} minuti.',
  errorRefusal: 'A questo non posso rispondere. Chiedimi del lavoro di Valentina.',
  errorGeneric: 'Qualcosa è andato storto da parte nostra. Riprova tra poco.',
};

const es: Dictionary = {
  open: 'Pregunta por el trabajo de Valentina',
  title: 'Ask Valentina',
  close: 'Cerrar el chat',
  demo: 'Demo',
  demoHint: 'Respuestas ya escritas, sin IA',
  intro:
    'Respondo preguntas sobre el perfil profesional de Valentina. Elige una o escribe la tuya.',
  suggestionsLabel: 'Preguntas sugeridas',
  suggestion1: '¿Con qué tecnologías trabaja?',
  suggestion2: '¿Cuál es su experiencia?',
  suggestion3: '¿Qué proyectos ha hecho?',
  suggestion4: '¿Cómo puedo contactarla?',
  conversationLabel: 'Conversación',
  you: 'Preguntaste:',
  bot: 'Respuesta:',
  inputLabel: 'Tu pregunta',
  placeholder: 'Escribe una pregunta',
  inputHint: 'Enter para enviar, Mayús + Enter para otra línea',
  send: 'Enviar',
  stop: 'Detener',
  waiting: 'Estoy escribiendo la respuesta',
  stopped: 'Interrumpida',
  incomplete: 'Respuesta incompleta',
  newTab: '(se abre en una pestaña nueva)',
  retry: 'Reintentar',
  errorOffline: 'No puedo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
  errorInterrupted: 'La respuesta se cortó. Puedes volver a preguntar.',
  errorBusy: 'Hay demasiadas solicitudes en este momento. Inténtalo en un minuto.',
  errorRateLimitOne: 'Has llegado al límite de preguntas. Inténtalo en un minuto, más o menos.',
  errorRateLimit: 'Has llegado al límite de preguntas. Inténtalo en unos {minutes} minutos.',
  errorRefusal: 'No puedo responder a esto. Pregúntame por el trabajo de Valentina.',
  errorGeneric: 'Algo salió mal de nuestro lado. Inténtalo en un momento.',
};

export const CHAT_TRANSLATIONS: Record<ChatLanguage, Dictionary> = { it, en, es };

export type ChatTranslate = (
  key: ChatTranslationKey,
  params?: Record<string, string | number>,
) => string;

export function chatTranslator(lang: ChatLanguage): ChatTranslate {
  return (key, params = {}) =>
    CHAT_TRANSLATIONS[lang][key].replace(/\{(\w+)\}/g, (match, name: string) =>
      String(params[name] ?? match),
    );
}
