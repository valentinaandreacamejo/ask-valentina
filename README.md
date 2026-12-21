# ask-valentina

> Draft — week 1: backend only. The Angular chat UI comes next.

A small chatbot that answers questions about Valentina's public professional profile.
It runs as a single Vercel serverless function that calls the Claude API
(`claude-haiku-5-5`) and streams the answer back to the browser with Server-Sent Events.

The bot only knows what is in [`data/profile.json`](data/profile.json). It says so when it
doesn't know, and it never discusses topics outside her professional profile.

## How it works

```
browser ──POST /api/chat──▶ CORS ▶ rate limit ▶ validation ▶ Claude API (streaming)
        ◀──── SSE: delta… done | error ────────────────────────────┘
```

| Path | Purpose |
| --- | --- |
| `api/chat.ts` | The only endpoint. Wiring only: builds the handler from `lib/`. |
| `lib/chat-handler.ts` | Request pipeline, Claude call, SSE relay, error mapping. |
| `lib/validate.ts` | Body parsing and validation. |
| `lib/rate-limit.ts` | `RateLimiter` interface + in-memory sliding-window implementation. |
| `lib/cors.ts` | Exact origin allowlist and preflight. |
| `lib/sse.ts` | SSE event format (the contract with the frontend). |
| `lib/system-prompt.ts` | System prompt, built around the profile. |
| `lib/config.ts` | Model, limits and allowed origins. |
| `data/profile.json` | The only source of facts. |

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
| 429 | `rate_limited` | Over 10 requests/hour for this IP (see `Retry-After`) |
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
- **Privacy in logs.** Logs contain status, timing and token counts only: never the API
  key, headers or what visitors wrote.

## Local development

Requirements: Node 24, an Anthropic API key.

```bash
npm install
npm test            # unit tests, the Claude API is simulated
npm run typecheck
npm run dev         # vercel dev, http://localhost:3000
```

The first `npm run dev` asks you to log in to Vercel and link the folder to a project.
`vercel dev` loads the project's **Development** environment variables, so add
`ANTHROPIC_API_KEY` there (dashboard, or `npx vercel env add ANTHROPIC_API_KEY development`).
See `.env.example` for the variables.

```bash
curl -N http://localhost:3000/api/chat \
  -H "Origin: http://localhost:4200" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"What stack does Valentina use?"}]}'
```

## Configuration

| Variable | Required | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | yes | — |
| `ALLOWED_ORIGINS` | no | `https://valentinacamejo.com,https://www.valentinacamejo.com,http://localhost:4200` |

Limits and the model live in `lib/config.ts`.
