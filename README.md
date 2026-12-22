# ask-valentina

> Draft — week 1: backend only. The Angular chat UI comes next.

A small chatbot that answers questions about Valentina's public professional profile.
It runs as a single Vercel serverless function that calls the Claude API
(`claude-haiku-5-5`) and streams the answer back to the browser with Server-Sent Events.
A free **demo mode** serves scripted answers built from the same profile, with no API calls.

The bot only knows what is in [`data/profile.json`](data/profile.json). It says so when it
doesn't know, and it never discusses topics outside her professional profile.

## How it works

```
browser ──POST /api/chat──▶ CORS ▶ rate limit ▶ validation ▶ Claude API (streaming)
        ◀──── SSE: delta… done | error ────────────────────────────┘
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
  Spanish, accents ignored) against five topics: stack, experience, projects, education,
  contacts. Questions about topics outside her professional profile are checked first and get
  a short reply that brings the conversation back to it; anything else gets a short list of what
  it can answer.
- Education is always listed in full. Experience and projects show at most three items, and the
  answer says so when some are left out.
- The reply language is guessed from common words in the question (English when unsure).
- Every fact comes from `profile.json`; when a section is empty the demo says so, like the
  live bot, and never fills the gap.
- The answer is streamed in chunks of 1–3 words: about 300 ms before the first chunk,
  then about 35 ms between chunks. Token counts in the logs are 0.

## API

`POST /api/chat`, with `Content-Type: application/json` and an allowed `Origin`.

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
the client should then discard the partial text. Because this is a POST, the browser reads the stream with `fetch()`
and a `ReadableStream` reader, not with `EventSource` (which only supports GET).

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

## Design decisions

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

## Known limitations

- **The in-memory rate limit is not shared between instances.** Each instance counts on its own
  and starts from zero when it is created, so a visitor can exceed the limit when requests reach
  different instances. In demo mode this costs nothing in API calls. **Before turning on live
  mode**, either add a shared counter (e.g. Redis, as a new `RateLimiter`) or accept the spend
  limit in the Anthropic Console as the only real protection.
- **The rate limit never triggers under `vercel dev`** (CLI 69.6.1): it starts a new process for
  every request, so the counter is always empty. To work on the 429 state in the frontend, mock
  the response.

## Local development

Requirements: Node 24. An Anthropic API key only for live mode.

```bash
npm install
npm test            # unit tests, the Claude API is simulated
npm run typecheck
npm run start:local # vercel dev, http://localhost:3000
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
