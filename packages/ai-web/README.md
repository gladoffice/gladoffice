<!-- SPDX-License-Identifier: Apache-2.0 -->

# Browser-direct AI

`mountAiPanel(container, options?)` mounts a shadow-DOM provider-settings and chat UI.
It returns `{ dispose() }`. `options.getContext` is invoked only after the user checks
“Include current document text” and presses Send. Nothing contacts a provider while
opening the panel, typing a key, storing settings, or opening a document.

Supported protocols: Anthropic Messages, OpenAI Chat Completions, Gemini
`generateContent`, and a custom OpenAI-compatible base URL. The client preserves
normalized tool calls and Gemini thought signatures. The initial implementation
buffers each provider turn and emits the completed result; it does not claim token-by-token streaming.
The legacy bridge retains editor tool-loop compatibility without importing a native transport.

## Storage and security

- Keys start in page memory, shared with same-origin editor frames through the
  top-level page's in-memory vault. No key is sent with a shell `postMessage`.
- Only an explicit “Remember my key” choice writes a key through
  `@gladoffice/platform.settings` to browser-local IndexedDB. Unchecking it removes
  a previously remembered copy. Forget removes the saved configuration.
- Browser-local storage is not encrypted or an isolation boundary against
  same-origin scripts, XSS, or browser extensions. The UI states this plainly.
- No cookies, referrer, request cache, redirects, proxy, login, tracking, or automatic
  retry of chat requests. No API key appears in a URL. Provider error bodies are not
  reflected into UI.
- Configured built-in providers have fixed HTTPS origins. A document's legacy
  `request.settings` cannot replace the endpoint or key. Custom endpoints reject
  userinfo, query strings, fragments, and insecure HTTP except loopback.
- Provider replies render as plain text, never HTML. Chat is held in memory only.

## Decisions

`decide(state, questions, { configuration })` from `@gladoffice/ai-web/decide` answers
typed questions (`noul`, `choice`, `score`) in the shapes of TypeSafe's System One API.
It uses one forced tool call to the chat model, or Jev through OpenRouter
(`openrouter.ai/api/v1/systemone`) when the user chose it in settings and gave an
OpenRouter key. Only those Jev calls retry: 429 and 529, with backoff, inside the same
user action. `src/jev.ts` has no runtime imports so that Node scripts can call TypeSafe
directly. See `docs/spec/ai.md`, Decisions.

## CORS limits

Anthropic requests set `anthropic-dangerous-direct-browser-access: true` along with
its version and API-key headers. OpenAI and Gemini use header authentication.
A custom service must allow the current app origin and its POST/OPTIONS requests,
including Authorization and Content-Type headers. HTTP loopback services may need
browser local-network permission and are subject to mixed-content rules. CORS
failures, offline failures, and blocked redirects can all appear as a generic fetch
failure; the UI does not pretend it can distinguish them or bypass CORS.

Direct personal BYOK is an explicit product tradeoff. Provider guidance recommends
keeping production keys server-side. GladOffice supplies no key and no backend:

- [Anthropic TypeScript SDK browser opt-in](https://github.com/anthropics/anthropic-sdk-typescript#requirements)
- [OpenAI API key safety](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety)
- [Google Gemini API keys](https://ai.google.dev/gemini-api/docs/api-key)

## Verification

`bun run --filter @gladoffice/ai-web test` covers provider payloads, authentication headers,
CORS/redirect safety, key-free URLs, explicit storage, quota errors, Gemini tool
signatures, and no-network settings operations. Real provider calls require the
user's own key and have not been made during development.
