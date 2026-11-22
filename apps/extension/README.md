<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/extension

GladOffice Bridge: the Manifest V3 browser extension (Chrome and Firefox from one source)
that connects GladOffice tabs to the native bridge host, so the user's own AI tools can
work in the live app. The message format is `@gladoffice/bridge-protocol`; the native host
and relay are the CLI's (`packages/cli`); the page side lives in `apps/web`.

## Public API

None: it is built into store packages, not imported. No `exports`.

## Layout

- `src/background.ts` (`createBackground`): keeps the GladOffice tabs, the native port and
  session bindings, and forwards chunked messages; `src/main-background.ts` is its entry.
  Agent host messages (`agent_*`, docs/spec/ai-acp.md) go by the tab's pageId, need no
  session, and a tab whose port goes away gets `agent_stop`. Probes and starts go only as
  the local agent settings allow, with the programs filled from them; the page's own
  programs are refused.
- `src/options.*`, `src/options-model.ts`: the options page, the local agent switch with
  its notice, the ticked agents and the custom command line, in `chrome.storage.local`.
- `src/content.ts` (`main-content.ts` entry): forwards between the page and the background.
- `src/popup.*`, `src/popup-view.ts`: host status, connected tabs, install help.
- `src/manifest.ts`: both manifests (permissions, ids, matches).
- `src/browser.ts`: the WebExtension API as interfaces, so tests run against fakes.
- `_locales/<locale>/messages.json`: popup and store strings (English the source).
- `icons/`, `scripts/build.ts` (Bun bundler), `tests/`; `STORE.md`: store listing text.

## Tests

- `bun run --filter @gladoffice/extension test` and `bun run --filter @gladoffice/extension typecheck`
- `bun run --filter @gladoffice/extension build` writes `dist/chrome/`, `dist/firefox/`,
  the store zips and the `dist/dev-*` builds (reproducible).
- E2E with the real extension (Chromium): `e2e/web/browser-bridge.spec.ts`.

## Rules

- Only the `nativeMessaging` and `storage` permissions (storage: the local agent
  settings); no host permissions, no `tabs`, no remote code, no `eval`, no minification.
- The content script never reads the extension's storage: only the background and the
  options page do, so a page cannot change what it may start.
- `zh_TW` and `pt_PT` are made at build time (from `zh_CN` with `tools/zh-tw.mjs`, and a
  copy of `pt_BR`); other locales come from the delegated translators, never by hand. The
  install command is never inside a translated string.
- The owner uploads to the stores; nothing here is automated.

## Spec

[docs/spec/browser-bridge.md](../../docs/spec/browser-bridge.md) (Extension, Security model).
