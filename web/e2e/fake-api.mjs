// A small stand-in for POST /api/chat, so e2e tests are fast, free and predictable.
// It is a real HTTP server: CORS, streaming and aborts go through the browser's network stack.
// The question decides the behaviour: see `replyTo`.
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 3100;
/** What happened to each question, for tests to check through GET /log. */
const log = new Map();

const CORS = {
  'Access-Control-Allow-Origin': 'http://localhost:4300',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Expose-Headers': 'Retry-After, X-Chat-Mode',
  'X-Chat-Mode': 'demo',
};

const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

function sendError(res, status, code, headers = {}) {
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify({ error: { code, message: code } }));
}

async function replyTo(question, messages, entry, res) {
  if (question.includes('[limit]')) {
    return sendError(res, 429, 'rate_limited', { 'Retry-After': '600' });
  }
  if (question.includes('[fail]') && entry.requests === 1) {
    return sendError(res, 500, 'internal_error');
  }
  if (question.includes('[busy]') && entry.requests === 1) {
    return sendError(res, 503, 'upstream_busy');
  }

  res.writeHead(200, { ...CORS, 'Content-Type': 'text/event-stream; charset=utf-8' });
  if (question.includes('[slow]')) {
    // Never finishes: only the visitor can end it.
    res.write(sse('delta', { text: 'The beginning of a long answer' }));
    return;
  }

  // Cut on purpose in the middle of events and of the two bytes of "è".
  const answer = `Risposta ${(messages.length + 1) / 2}: è così. https://example.com/cv.`;
  const bytes = Buffer.from(
    answer
      .split(/(?<= )/)
      .map((text) => sse('delta', { text }))
      .join('') + sse('done', {}),
  );
  for (let i = 0; i < bytes.length; i += 37) {
    res.write(bytes.subarray(i, i + 37));
    await wait(10);
  }
  res.end();
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/log') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(log.get(url.searchParams.get('question')) ?? null));
  }
  if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end();
  if (req.method !== 'POST') return sendError(res, 405, 'method_not_allowed');

  let body = '';
  for await (const chunk of req) body += chunk;
  const { messages } = JSON.parse(body);
  const question = messages.at(-1).content;

  const entry = log.get(question) ?? { requests: 0, aborted: false };
  entry.requests++;
  log.set(question, entry);
  res.on('close', () => {
    if (!res.writableFinished) entry.aborted = true;
  });
  await replyTo(question, messages, entry, res);
}).listen(PORT);
