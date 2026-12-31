<!-- SPDX-License-Identifier: Apache-2.0 -->

# Browser-direct AI

`mountAiPanel(container, options?)` mounts a shadow-DOM provider-settings and chat UI.
It returns `{ dispose() }`. `options.getContext` is invoked only after the user checks
“Include current document text” and presses Send. Nothing contacts a provider while
opening the panel, typing a key, storing settings, or opening a document.

Supported protocols: Anthropic Messages, OpenAI Chat Completions, Gemini
`generateContent`, and a custom OpenAI-compatible base URL. The client preserves
normalized tool calls and Gemini thought signatures, and answers stream (`provider-stream.ts`).
The ready-made providers' hosts are in `connect-hosts.ts`.
The legacy bridge retains editor tool-loop compatibility without importing a native transport.

**Local agent (ACP)** (docs/spec/ai-acp.md): `acp-agents.ts` (the shared agent list of
`@gladoffice/bridge-protocol/local-agents` with install and login lines), `acp-client.ts`
(our own ACP JSON-RPC client over an `AgentHost`), `acp-session.ts` (`createAcpSession`, an
`AgentSession` on the user's agent, exported from the main entry; it names the agent by
its id, the host takes the program from the user's settings), `acp-settings.ts` (the
settings' agent menu of ticked agents and Status line) and `acp-local-settings.ts` (the
desktop app's switch, notice and ticked agents). `mountAiPanel` takes `agentHost` for the
probe. Tests: `tests/acp-*.test.ts`, with a test-only Node agent host
(`tests/acp-node-host.ts`) running `e2e/fixtures/acp/fake-acp-agent.mjs`.

## Storage and security

- Keys start in page memory, in the shell (the top page) only: a module-scoped
  object (`src/settings-session.ts`), never a window global. Editor frames get a
  key-free configuration (the key reads `KEY_HELD_BY_SHELL`) and send their provider
  requests through the shell (`window.__gladofficeAiShell`, frozen and not replaceable),
  which puts the key into the headers only for the configured provider's origin.
  No key crosses into a frame or a `postMessage` (docs/spec/ai.md, Keys stay in the shell).
- Only the shell reads or writes the remembered configuration (IndexedDB or the
  desktop keychain).
- Only an explicit “Remember my key” choice writes a key through
  `@gladoffice/platform.settings` to browser-local IndexedDB. Unchecking it removes
  a previously remembered copy. Forget removes the saved configuration.
- Browser-local storage is not encrypted or an isolation boundary against
  same-origin scripts, XSS, or browser extensions. The UI states this plainly.
- In the web app the user may also encrypt the remembered key with a passphrase
  (`src/key-seal.ts`: PBKDF2-SHA-256, AES-GCM, WebCrypto only); the first keyed request
  of a page asks for it in `KeyUnlockDialog.svelte` (`src/key-unlock.ts`, loaded on use),
  and the derived key stays in `settings-session.ts` for that page (docs/spec/ai.md,
  Encrypt the API key with a passphrase).
- No cookies, referrer, request cache, redirects, proxy, login or tracking. A request is sent
  again by itself only when the provider names a limit it can meet or a short time to wait
  (docs/spec/ai.md, Provider limits). No API key appears in a URL. Provider error bodies are not
  reflected into UI.
- Configured built-in providers have fixed HTTPS origins. A document's legacy
  `request.settings` cannot replace the endpoint or key. Custom endpoints reject
  userinfo, query strings, fragments, and insecure HTTP except loopback.
- Provider replies render from data, never as HTML. Chat is held in memory only.

## Requests outside a conversation

`@gladoffice/ai-web/pictures` and `./picture-dialog`: Generate a picture and Generative fill
(docs/spec/generated-pictures.md).

`askProvider(ask, { lang, at, signal })` from `@gladoffice/ai-web/ask-provider` sends one request
to the user's provider for an editor's own control and tells a failure in the interface language.
`TranslateDocumentDialog.svelte` is Translate document's dialog in Docs, Sheets, Slides, Design and PDF; the
editor gives it a `TranslateHost` (docs/spec/translate-document.md).

`decide(state, questions, { configuration })` from `@gladoffice/ai-web/decide` answers
typed questions (`noul`, `choice`, `score`) with one forced tool call to the user's chat
model. See `docs/spec/ai.md`, Decisions.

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
signatures, and no-network settings operations. The tests use a mocked provider; a real one needs
the user's own key and is tried by hand.
