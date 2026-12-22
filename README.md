# ask-valentina

[![CI](https://github.com/valentinaandreacamejo/ask-valentina/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/valentinaandreacamejo/ask-valentina/actions/workflows/ci.yml)

A small chatbot that answers questions about Valentina's public professional profile:
an Angular chat widget and a streaming API.

**Try it on [www.valentinacamejo.com](https://www.valentinacamejo.com)**: the button is at the
bottom right. It is online in demo mode, so the answers are scripted and no AI is involved.

[![The chat open on the portfolio, answering a question about her experience](docs/chat-widget.png)](https://www.valentinacamejo.com)

The API runs as a single Vercel serverless function that calls the Claude API
(`claude-haiku-5-5`) and streams the answer back to the browser with Server-Sent Events.
A free **demo mode** serves scripted answers built from the same profile, with no API calls.

The bot only knows what is in [`data/profile.json`](data/profile.json). It says so when it
doesn't know, and it never discusses topics outside her professional profile, nor her job
search, availability or salary.

## How it works

```mermaid
flowchart LR
  subgraph browser ["Browser: Angular widget"]
    ui["ChatWidget<br/>signals, it / en / es"] --> store["ChatStore<br/>NgRx SignalStore, switchMap"]
    store --> service["ChatStreamService<br/>fetch, SSE parser, retry"]
  end
  subgraph vercel ["Vercel function: POST /api/chat"]
    cors["CORS"] --> limit["Rate limit"] --> valid["Validation"] --> mode{Mode}
    mode -- demo --> scripted["Scripted answers"]
    mode -- live --> claude["Claude API"]
    profile[(profile.json)] --> scripted
    profile -- system prompt --> claude
  end
  service -- question and history --> cors
  scripted -. "SSE: delta… done | error" .-> service
  claude -. "SSE: delta… done | error" .-> service
```

| Path | Purpose |
| --- | --- |
| `api/chat.ts` | The only endpoint. Wiring only: picks the mode and builds the handler from `lib/`. |
| `lib/chat-handler.ts` | Request pipeline, Claude call, SSE relay, error mapping. |
| `lib/validate.ts` | Body parsing and validation. |
| `lib/rate-limit.ts` | `RateLimiter` interface + in-memory sliding-window implementation. |
| `lib/cors.ts` | Exact origin allowlist and preflight. |
| `lib/sse.ts` | SSE event format (the contract with the frontend). |
| `lib/system-prompt.ts` | System prompt, built around the profile. |
| `lib/chat-mode.ts` | Chooses demo or live mode. |
| `lib/demo/` | Demo client and scripted answers. |
| `lib/config.ts` | Model, limits and allowed origins. |
| `data/profile.json` | The only source of facts. |
| `web/` | Angular app: the widget and a playground page. Not part of the API deployment. |
| `web/src/app/chat-widget/data/` | `ChatStreamService`, SSE parser, event and error types. |
| `web/src/app/chat-widget/state/` | `ChatStore` and the history sent with each question. |
| `web/src/app/chat-widget/ui/`, `i18n/` | Presentational components and texts. |
| `web/e2e/` | Playwright tests and their fake API. |

## Modes: demo and live

| Mode | Answers come from | Cost |
| --- | --- | --- |
| `live` | The Claude API (`claude-haiku-5-5`), guided by the system prompt | Paid, per token |
| `demo` | Scripted answers built from `data/profile.json` by keyword matching | Free, no API calls |

The mode is chosen once, when the function starts, from `CHAT_MODE` and `ANTHROPIC_API_KEY`:

| `CHAT_MODE` | `ANTHROPIC_API_KEY` | Mode |
| --- | --- | --- |
| `demo` | any | demo |
| `live` | set | live |
| `live` | missing | live: requests fail with `500 server_misconfigured`, on purpose, so the misconfiguration is visible |
| unset | set | live |
| unset | missing | demo |
| anything else | any | demo, with a warning in the logs (when in doubt, don't spend) |

The value is case-insensitive and trimmed. **Set `CHAT_MODE=demo` explicitly in production
until the live bot is wanted**: otherwise adding a key later switches to live on its own.

Every response carries an `X-Chat-Mode: demo | live` header (also listed in
`Access-Control-Expose-Headers`, so the frontend can read it) so the UI can show a "demo" label.

### How the demo works

- `lib/demo/demo-client.ts` implements the same `ChatClient` interface as the Anthropic SDK
  client and emits the same stream events in the same order (`message_start`, text deltas,
  `message_delta`, `message_stop`). The handler runs exactly the same code in both modes:
  validation, rate limit, SSE relay, logging and cancellation are all exercised by the demo.
- `lib/demo/demo-answers.ts` matches keywords in the last question (Italian, English and
  Spanish, accents ignored) against six topics: current employer, stack, experience, projects,
  education, contacts. Questions about job search, availability or salary are checked first and
  get a short, neutral reply that brings the conversation back to her profile, without contacts.
  Asked which company she works for, it gives her current role and company from the profile.
  A question it can't place gets what it can answer, who she is and what she does now in two
  lines (both from the profile), and two example questions that work.
- Education is always listed in full. Experience and projects show at most three items, and the
  answer says so when some are left out.
- The reply language is guessed from common words in the question (English when unsure).
- Texts in `profile.json` can have an Italian, an English and a Spanish version, so a demo answer
  is in one language. Live mode gets only the English one: the model answers in the visitor's
  language anyway, and the other two would only add tokens to pay for.
- Every fact comes from `profile.json`; when a section is empty the demo says so, like the
  live bot, and never fills the gap.
- The answer is streamed in chunks of 1–3 words: about 300 ms before the first chunk,
  then about 35 ms between chunks. Token counts in the logs are 0.

## API

`POST /api/chat`, with `Content-Type: application/json` and an allowed `Origin`.

In production: `https://ask-valentina-sigma.vercel.app/api/chat`. It accepts requests from the
portfolio and from `http://localhost:4200` only, 10 per hour for each IP address.

```json
{
  "messages": [
    { "role": "user", "content": "What does Valentina work with?" },
    { "role": "assistant", "content": "She works mainly with Angular…" },
    { "role": "user", "content": "Any recent projects?" }
  ]
}
```

Input rules: 1–20 messages, alternating, starting and ending with `user`; plain-text
content only; at most 1,000 characters per message, 8,000 in total, 32 KB of body.

On success the response is `text/event-stream`:

```
event: delta
data: {"text":"She recently built "}

event: done
data: {}
```

`done` carries `{"truncated":true}` if the reply hit the length cap. If the answer fails
midway, an `error` event replaces `done`: `{"code":"refusal"|"upstream_error","message":"…"}`;
the widget keeps the partial text and marks it as incomplete. Because this is a POST, the browser
reads the stream with `fetch()` and a `ReadableStream` reader, not with `EventSource` (which only
supports GET).

Errors before the stream starts are JSON, `{"error":{"code":"…","message":"…"}}`:

| Status | Code | When |
| --- | --- | --- |
| 400 | `invalid_json`, `invalid_request` | Malformed or invalid body |
| 403 | `forbidden_origin` | Origin missing or not allowed |
| 405 | `method_not_allowed` | Not POST/OPTIONS |
| 413 | `payload_too_large` | Body over 32 KB |
| 415 | `unsupported_media_type` | Not `application/json` |
| 429 | `rate_limited` | Over the hourly limit for this IP, 10 by default (see `Retry-After`) |
| 500 | `server_misconfigured`, `internal_error` | Missing/invalid API key, unexpected error |
| 502 / 504 | `upstream_unavailable` | Claude API overloaded, failing or unreachable |
| 503 | `upstream_busy` | Claude API rate limit reached |

## Design decisions: API

- **Data minimisation over prompt rules.** The profile holds only public professional
  information; anything else is out of scope.
- **Haiku 5.5 at `effort: "low"`.** Short factual answers over a small document: the
  fastest, cheapest model is enough. Adaptive thinking stays on (the recommended setting);
  low effort keeps it short. `max_tokens` leaves room for thinking.
- **Prompt caching.** The system prompt + profile is identical on every request, so it is
  marked with `cache_control` and later requests read it from the cache.
- **Only text reaches the browser.** The SSE contract is three events; thinking blocks and
  raw API events stay on the server.
- **Real status codes for upstream errors.** The handler waits for the first stream event
  before replying, so auth, rate-limit and overload errors become proper HTTP codes
  instead of a 200 followed by an error.
- **Cancellation.** If the visitor leaves, the upstream request is aborted and stops
  consuming tokens.
- **Rate limit: in memory, behind an interface.** A sliding window of 10 requests per IP
  per hour. On serverless each instance has its own memory, so this is best-effort; it
  stops casual abuse, and the hard cost ceiling is the spend limit in the Anthropic
  Console. Moving to a shared store (e.g. Upstash Redis) means a new `RateLimiter`
  implementation, with no change to the handler.
- **CORS is not security.** It only restrains browsers. The allowlist is exact; requests
  without an allowed `Origin` are rejected, which filters lazy bots. Real protection =
  rate limit + spend cap.
- **Privacy in logs.** Logs contain mode, status, timing and token counts only: never the
  API key, headers, environment values or what visitors wrote.
- **The handler depends on an interface, not on the SDK.** `ChatClient` only describes
  `messages.stream()`, the one method the handler uses. The real SDK client satisfies it
  as is, and so do the demo client and the test fakes (interface segregation).

## Design decisions: widget

- **`fetch` inside an Observable.** `EventSource` can only send GET requests. `fetch` gives the
  raw stream, the headers and an `AbortSignal`; the Observable turns "unsubscribe" into "abort",
  so cancelling in the UI also stops the work on the server.
- **A parser with memory.** Network chunks ignore event boundaries. The parser keeps the
  incomplete part until the next chunk, and decodes with `stream: true` so a character split
  between two chunks survives.
- **`switchMap` for questions and stop.** Both go through the same stream, so a new question or a
  stop cancels the current answer. Errors are caught inside it: outside, the first error would
  end the chat.
- **Careful retries.** At most two, after about 1 and 2 seconds with some randomness, only for
  network errors and 503, and only before any text has arrived: later, the visitor would see the
  beginning twice. Never if `Retry-After` is over 5 seconds, which includes the 503 this API sends.
- **NgRx SignalStore.** One place for the state, changed only by its own methods. For a widget
  this small, a service with signals would also do: it is here to keep async flow (RxJS) and
  state (signals) clearly apart, and to show the library in use.
- **Only complete exchanges go back to the API**, within its limits. Stopped or failed answers
  stay on screen but not in the history.
- **Accessibility.** A native `<dialog>`: modal on phones, where it covers the page, non-modal on
  larger screens. Focus moves in and back out, Esc closes, and screen readers hear the answer once,
  when it is complete. Movement is removed under `prefers-reduced-motion`.
- **No `innerHTML`.** Answers are plain text; only https and email addresses become links.
- **Zoneless and OnPush**, the defaults in Angular 22: the view updates because signals change.

## Known limitations

- **The in-memory rate limit is not shared between instances.** Each instance counts on its own
  and starts from zero when it is created, so a visitor can exceed the limit when requests reach
  different instances. In demo mode this costs nothing in API calls. **Before turning on live
  mode**, either add a shared counter (e.g. Redis, as a new `RateLimiter`) or accept the spend
  limit in the Anthropic Console as the only real protection.
- **The rate limit never triggers under `vercel dev`** (CLI 69.6.1): it starts a new process for
  every request, so the counter is always empty. To work on the 429 state in the frontend, mock
  the response.
- **Live mode has not been tried with the real API yet.** Tests simulate it.
- **A blocked origin looks like a network error.** Its 403 has no CORS headers, so the browser
  hides it from the widget, which retries it.
- **The widget has no timeout.** If the connection hangs without closing, it keeps waiting until the
  visitor presses stop.
- **Truncated answers are not flagged.** The service reads `truncated` from the `done` event, but the
  store ignores it, so a live answer cut at the length cap would look complete. Demo answers are
  never cut.
- **The conversation is not saved**: reloading the page starts a new one.
- **Browser tests run on Chromium only.**

## Local development

Requirements: Node 24. An Anthropic API key only for live mode.

The API, from the repository root:

```bash
npm install
npm test            # unit tests, the Claude API is simulated
npm run typecheck
npm run start:local # vercel dev, http://localhost:3000
```

The widget, in a second terminal:

```bash
cd web
npm install
npm start           # playground, http://localhost:4200
npm test            # unit tests
npx playwright install chromium   # once
npm run e2e         # browser tests; they start their own fake API
```

The script is not called `dev` on purpose: `vercel dev` runs the project's own `dev` script, so
it refuses to start if that script is `vercel dev` itself (`DEV_RECURSIVE_INVOCATION`).

Before the first start, run `npx vercel login` and `npx vercel link`.
`vercel dev` loads the project's **Development** environment variables. With no variables
at all the function starts in demo mode. For live mode, add `ANTHROPIC_API_KEY` (and
`CHAT_MODE=live`) there: dashboard, or `npx vercel env add ANTHROPIC_API_KEY --environment development`.
See `.env.example` for the variables. `curl -i` shows the `X-Chat-Mode` header.

```bash
curl -N http://localhost:3000/api/chat \
  -H "Origin: http://localhost:4200" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"What stack does Valentina use?"}]}'
```

## Configuration

| Variable | Required | Default |
| --- | --- | --- |
| `CHAT_MODE` | no | `live` if `ANTHROPIC_API_KEY` is set, `demo` otherwise |
| `ANTHROPIC_API_KEY` | live mode only | — |
| `ALLOWED_ORIGINS` | no | `https://valentinacamejo.com,https://www.valentinacamejo.com,http://localhost:4200` |
| `RATE_LIMIT_PER_HOUR` | no | `10` (also used if the value is not a positive whole number) |

To raise the rate limit locally only, add the variable to the project's Development environment:
`npx vercel env add RATE_LIMIT_PER_HOUR --environment development`, then restart
`npm run start:local`. Leave it unset in Production. With the current CLI (69.6.1) the limit never
triggers under `vercel dev` anyway: see [Known limitations](#known-limitations).

Other limits and the model live in `lib/config.ts`.

## Using the widget in another Angular app

1. Copy `web/src/app/chat-widget/` and install `@ngrx/signals`.
2. Provide the API address: `{ provide: CHAT_API_URL, useValue: 'https://…/api/chat' }`.
3. Add `<app-chat-widget [lang]="lang()" />`, and the site's origin to `ALLOWED_ORIGINS`.

Colours and fonts follow the page's CSS variables (`--color-dark`, `--font-headline`…) when they
exist. If the page blocks scrolling with `html:has(dialog[open])`, use `dialog:modal` instead:
on large screens the chat is not modal and the page should keep scrolling.

The portfolio does exactly this: it holds a copy of the folder, tests included.

## Tests and continuous integration

| Suite | Tool | Tests |
| --- | --- | --- |
| API | Vitest | 207 |
| Widget: service, store, components | Vitest, Angular TestBed | 91 |
| Widget in a real browser, with a fake API | Playwright | 8, on a desktop and a phone profile |

Of the 16 Playwright runs, 2 are skipped on purpose: the keyboard test on the phone and the phone
layout test on the desktop.

GitHub Actions runs all of them on every push, with type checking and builds. It does not deploy:
the API is published by hand with `npx vercel deploy --prod`.

## How I used Claude Code

This project was built with [Claude Code](https://claude.com/claude-code), and I would rather say
exactly how than leave it to be guessed.

**Claude Code wrote the code**: the API, the Angular widget, the tests, the CI workflow and this
README. I had planned to write `ChatStreamService` myself, against tests prepared for me; in the
end I had Claude Code write it too.

**I directed the project.** My part was:

- **Goal and requirements.** What the bot is for, the stack, and how the widget must behave: RxJS
  for the stream, a new question that cancels the previous one, a stop button, three languages,
  keyboard and screen reader support.
- **Privacy.** Which facts about me the bot may use, checked against my CV and my site; no phone
  number, no address, no client names; which topics are out of scope, and a neutral way to decline
  them. Before the first push I asked for an audit of the whole git history.
- **Security and costs.** A demo mode that costs nothing, 10 questions per hour for each visitor,
  and live mode off until there is a shared counter or a spending cap that is enough on its own.
- **Approving plans.** Claude Code proposed plans with their trade-offs and I approved or changed
  them: when a failed request is retried, for example, or what happens to a stopped answer.
  Nothing was pushed without my approval.
- **Asking for real tests, and for fixes.** I asked for the API to be tried with real requests, not
  only unit tests, and decided what to correct from the answers.

**What that found**, with all the unit tests passing:

- some questions were answered in the wrong language, and one that should have been declined was not;
- a shortened list of my studies read as if it were complete;
- Italian and Spanish answers contained English descriptions;
- the in-memory rate limit never triggers under `vercel dev`;
- a deployment would have published the source files as static files.

The tests for the stream were themselves tested, by breaking a working solution on purpose in eight
ways and checking that the right tests failed.
