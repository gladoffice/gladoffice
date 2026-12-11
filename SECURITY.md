<!-- SPDX-License-Identifier: Apache-2.0 -->

# Security policy and boundaries

This describes the current source, not a security certification or a completed
release audit. GladOffice is a local-first static web/PWA application with a desktop app.
The desktop app is moving from Tauri to Electron (owner decision, 2026-12-10); no Tauri
desktop package ships, and the first release is the web app only. There is no signed-in GladOffice account
and no GladOffice AI proxy. See [the handover](docs/HANDOVER.md) for verification that
remains open.

## Reporting a vulnerability

Report privately through GitHub's **Report a vulnerability** button on the repository's
Security tab:
<https://github.com/gladoffice/gladoffice/security/advisories/new>. Do not open a public
issue for a vulnerability. No response-time commitment is made here.

Do not publish credentials, private documents, or working exploit details anywhere public.
A useful report includes the commit/build version, operating system and browser (or the
desktop app's version), affected entry point, reproduction steps, and a minimal synthetic
file when possible. Remove personal data and keys.

## Supply chain

- No page of the app or its sites loads script, style, font or WebAssembly from another
  company's servers; the CSP in `apps/web/public/_headers` enforces it (`script-src 'self'`
  plus pinned hashes).
- Every web release is built by GitHub Actions from a tag, with a SHA-256 manifest of every
  deployed file and a GitHub build attestation; `node tools/release-manifest.mjs --check
https://gladoffice.com/` compares the live site with it ([docs/RELEASE.md](docs/RELEASE.md)).
- Dependencies are installed from lockfiles with integrity hashes and without install
  scripts, in CI and locally; a new third-party npm dependency needs a reviewed allowlist
  entry; the deploy tool (wrangler) has its own lockfile; actions are pinned by commit; an
  OSV scan reports known advisories weekly ([docs/testing/ci.md](docs/testing/ci.md),
  Supply chain).
- Desktop updates install only when signed with our key, whose public half is built into
  the app.

## Local files, storage and offline use

- Document parsing and editing run in the browser or desktop webview. Browser
  file selection and File System Access, where available, are implemented by
  `packages/platform`; other browsers use selection/download fallbacks.
- Recent documents, recovery copies, settings and saved handle information use
  IndexedDB (`packages/platform/src/storage.ts`). GladOffice does not add encryption
  to this store. Code running with the application's origin can access it;
  browser profiles, extensions and a compromised device are additional risks.
- Offline use depends on assets having been loaded and cached. Initial loads and
  application updates contact the hosting origin. Browser storage can be cleared
  or evicted; it is not a backup or a guarantee that every editor is available
  offline. Save important files independently.
- Local-first does not mean that arbitrary document content is safe. Parsers,
  WASM engines, preview sanitizers and their dependencies are part of the attack
  surface. Malformed-file handling, unintended network activity and access to
  another document or native file are relevant security findings.

## Web origin and content boundaries

The shell and editor islands are trusted application code. Editor iframes use
`editor.html` on the same origin and are not a security boundary against a
compromised editor. The initial editor handshake checks the parent and origin
(`apps/web/src/editor-runtime.ts`); typed MessagePort protocols and agent request
validation do not turn same-origin code into an isolated principal.

`apps/web/public/_headers` supplies the static-host CSP and other response
headers. The deployment must actually serve these headers; merely copying the
HTML is insufficient. The desktop app configures its own CSP. The web policy permits HTTPS
connections broadly and HTTP localhost/127.0.0.1 endpoints; it is not an
allowlist of the single configured AI provider. The desktop policy permits no
outside host at all: its few outgoing requests are sent by the app
([desktop network access](docs/spec/desktop-network.md)). Application-level request
controls and input handling remain necessary.

Untrusted previews have narrower, route-specific controls:

- Code & Text Markdown/HTML previews use a frame without script permission and a
  document CSP with `script-src 'none'`; Markdown and SVG also use DOMPurify
  (`apps/code/src/preview.ts`, `CodeEditor.svelte`). SVG previews are images.
- PDF HTML conversion sanitizes markup, filters CSS/resources and supplies a
  restrictive conversion-document CSP (`apps/pdf/src/engine/convert/html/`).
  Its frame permits scripts for trusted renderer callbacks, while the input
  document CSP forbids input scripts. The frame flags alone are not the boundary.
- Docs format imports and other conversion/export routes have their own guards.
  Do not infer that one sanitizer protects every editor or that an exported HTML
  file retains the application's browser protections when opened elsewhere.

## Optional AI and key handling

`packages/ai-web/src/settings.ts` and `client.ts` implement direct BYOK requests
for Anthropic, OpenAI, Gemini and a custom OpenAI-compatible endpoint. There is no
account-proxy fallback. The configured provider receives request content, which
can include document context, selections, attachments, images and tool results.
Its data handling, charges and availability are outside this repository.

- Keys default to a memory-only vault shared by trusted same-origin editor
  frames. They are not sent through the agent MessagePort protocol, but this is
  not protection from arbitrary code already running in the same origin.
- Explicitly choosing Remember stores the configuration, including the key,
  **unencrypted in IndexedDB** in a browser. This is not an OS keychain or
  encrypted credential store. In the desktop app it goes to the operating
  system's keychain instead (macOS Keychain, Windows Credential Manager, the
  Secret Service on Linux), as one entry of GladOffice's own service; the webview
  can reach only the entries the app names (`keychain.rs`). Code running in the
  webview can still read the key while it is in memory.
- Forget revokes the in-memory configuration immediately and attempts to remove
  the stored configuration. Storage failures produce a warning; successful local
  removal does not revoke a provider key or erase content already sent.
- Custom endpoints require HTTPS, except HTTP `localhost` and `127.0.0.1`.
  Embedded credentials, query strings and fragments are rejected. The user must
  trust the endpoint; local HTTP is unencrypted and is not permitted by every
  deployment's CSP. Do not enter keys on an untrusted GladOffice host.
- In the desktop app, provider and decision requests (and PDF timestamp
  requests) are sent by the app itself (`fetch.rs`), so browser CORS does not
  apply: only POST, HTTPS (HTTP only to `localhost` and `127.0.0.1`), no cookies,
  origin or referrer, and no redirects. This lets a compromised frontend post to
  and read from any HTTPS host through the app; the webview's own CSP no longer
  allows outside hosts, so this is the one way out and is limited to POST.
- The shared runtime starts provider calls on explicit Send/action, not on
  settings, context inspection or editor opening. It validates operation
  contracts and guards source/session/access generations. Cancellation cannot
  retract a request already sent or undo an edit already committed.
- AI has no save/export authority in the shared agent contract. Undo support is
  capability-specific, not a promise of universal rollback. Production panel
  wiring and strong Sheets mixed source/output undo are still incomplete; mock
  provider tests do not establish paid-provider CORS or full product acceptance.

There is another explicit network feature: optional PDF digital-signature
**timestamping** sends a SHA-256 signature message imprint and request metadata
to the user-selected HTTPS RFC 3161 service. It requires imported trusted roots,
omits browser credentials, rejects redirects and bounds the response
(`apps/pdf/src/engine/sign/pki.ts`). It does not send the full PDF in that request.
Opening external links also leaves the application. The source therefore must
not be described as having an unconditional ban on all non-AI external traffic.

## Desktop app boundary

The desktop app embeds the static frontend and reaches the system only through a fixed
list of the app's own commands, implemented in Rust and allowed only to the main window's
own content; the page has no direct dialog, file or network permission. In the Electron
app the page runs with context isolation, the renderer sandbox and no Node integration, and
reaches those commands through one preload object; Electron's fuses turn off running as
Node and load the app only from its integrity-checked archive. The current source still
holds the Tauri shell (`apps/desktop/src-tauri/`), which no release ships.

The native open and save dialogs run inside the app's own commands, which record
the paths the user chose. Launch arguments and OS open events are recorded the
same way. `read_file` and `write_file` refuse any other path, so a compromised
frontend cannot read or overwrite arbitrary files; it can still reach every file
the user has granted, including earlier grants kept in `granted-paths.json` in the
app data directory so that in-place save works after a restart. See
[desktop file access](docs/spec/desktop-file-access.md).

The app is also a bridge endpoint for AI clients of the same OS user
([browser bridge](docs/spec/browser-bridge.md#desktop-endpoint)): a socket in a
user-only directory (a named pipe on Windows), with the same per-client approval
in the page as in a browser. Clients reach only the workspace control; harness
saves are written by the CLI, never through the app's file grants.

Writes use a sibling temporary file followed by rename. This is a save-integrity
mechanism, not encryption, path authorization or a general crash-durability
proof. Installation, OS file associations, signing/notarization and supported-OS
runtime acceptance are separate release gates.

## Outside agents

The Node CLI and MCP server (`packages/cli`) run outside the browser. They can
read/write files with the invoking user's permissions; a browser sandbox does
not constrain them. Only connect trusted agents/clients, and review the scope
and network exposure of an MCP configuration before enabling it. Provider,
browser, webview and OS vulnerabilities may also need reporting upstream; a
related failure in GladOffice's handling remains relevant here.
