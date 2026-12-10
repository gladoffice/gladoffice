<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop network access

The desktop webview talks to nothing but the app itself and our own template, picture
and font sites, whose files the app does not ship (owner decision 2026-11-10;
[desktop.md](desktop.md#what-the-app-carries)). The mobile app has the same commands and
the same CSP ([mobile.md](mobile.md), Templates, pictures and fonts). Every other request
it makes is either to its own content or to the app's IPC; the few requests that must leave the
computer are sent by the app's Rust code on the webview's behalf (`fetch_send`,
`fetch_read`, `fetch_cancel` in `apps/desktop/src-tauri/src/fetch.rs`), so the webview's
CSP can close everything else (decided 2026-10-17).

## The CSP's `connect-src`

`tauri.conf.json`: `connect-src 'self' ipc: http://ipc.localhost blob:` and the sites
(`https://tmpl0.gladoffice.com https://img0.gladoffice.com https://img1.gladoffice.com
https://img2.gladoffice.com https://font0.gladoffice.com https://font1.gladoffice.com`), which also appear in `img-src` (pictures) and `font-src`
(fonts). `BASE_CSP` and `siteCsp` in `apps/desktop/scripts/app-web.mjs` make it.

| Source                         | Who needs it                                                                                                                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'self'`                       | The app's own files: editor chunks and WASM (`prefetch.ts`, the wasm prefetch worker), the LibreOffice converter (`convert/`), OCR data, PDF faces and subsets, `editor-preload.json`. In `tauri dev`, the dev server. |
| `ipc:`, `http://ipc.localhost` | Tauri's IPC (Linux and macOS use `ipc:`, Windows `http://ipc.localhost`): every app command, the bridge endpoint's mail, the keychain and `fetch_*`.                                                                   |
| `blob:`                        | Reading back object URLs the app made itself: pictures and clips not yet saved (artboard export, `inlineBlobImages`; pptx media). The web CSP allows it too; the desktop one lacked it.                                |

`style-src` and `font-src` also allow `blob:`, as the web CSP does: the e-book reader hands a book's own stylesheets and
fonts to its page as object URLs ([viewers.md](viewers.md)); without it a book shows unstyled
(test: e-book stylesheets and fonts load from object URLs, as on the web).

`frame-src` has no `data:` (nothing frames a `data:` page), and the policy sets
`base-uri 'none'` and `form-action 'none'` as the web's does (owner decision, 2026-11-24;
test: the apps frame no data: page, set no base address and submit no form).

Removed: `https:`. It was there for the in-app AI and the PDF timestamp authority,
which now go through the app. What else was checked (2026-10-17): the service worker is the web build's and does not
run under the app's own scheme; Docs fetches image URLs only from its own origin
(`apps/docs/src/web/shared.ts`); the template, picture and font sites are the ones the build sets in
`GLADOFFICE_TEMPLATES_URL`, `GLADOFFICE_IMAGES_URL` and `GLADOFFICE_FONTS_URL` (both apps'
builds); external links open in the system browser (navigation, not `connect-src`). A future
feature that needs another host goes through `fetch_send` or adds that host here, with a
line in this table.

## The update check

The app's Rust code, not the webview, fetches `latest.json` and the update packages from
GitHub's release downloads (`github.com`, which redirects to its download host), once a
day unless the user chose **Don't check** (owner decision, 2026-11-10;
[desktop.md](desktop.md#updates)). It sends no identifier beyond the app's version in the
User-Agent the plugin sets.

## OpenH264 from Cisco

On Linux, only after the user turns on Settings › Video export › "OpenH264 Video Codec
provided by Cisco Systems, Inc." and confirms the download in the dialog that names the
site (owner decision, 2026-12-03), the app's Rust code (not the webview, so no CSP change)
downloads one pinned file from `https://ciscobinary.openh264.org/`: HTTPS only, no
redirect, at most 4 MiB, User-Agent `GladOffice/<version>` and nothing else
(owner-approved exception, 2026-12-02; [desktop.md](desktop.md#openh264-from-cisco)).

## Requests sent by the app

- **What.** `platform.network.fetch` (`desktopFetch` in `@gladoffice/platform`) is a
  `fetch` for POST requests with a text or byte body: the AI providers and decisions
  (`providerFetch()` in `@gladoffice/ai-web`, [ai.md](ai.md#desktop)) and the PDF
  timestamp authority the user names (the PDF editor's `Platform.fetch`, passed to
  `signDocument` as `fetch`); and for GET requests without a body, Test connection's
  model list (a custom endpoint's `/models`, and a fixed provider's model, whose answer
  Test connection lets go so the app closes the request). Any other method, a POST without
  a body, a GET with one, and a `Request` object (whose own method, headers and body only
  `init` would give) are refused before anything is sent.
- **The wire.** `fetch_send` takes the body as the raw invoke body (empty for a GET) and
  `{ id, url, method, headers }` as a percent-encoded JSON header (`method` `GET` or
  `POST`, POST when it is missing), sends the request and answers
  status and headers; `fetch_read` answers the next piece of the response body (empty at
  the end); `fetch_cancel` aborts a request being sent or read (the request's abort
  signal). A page load cancels the page's open requests.
- **Limits.** HTTPS only, or HTTP to `localhost` and `127.0.0.1`, or HTTP to exactly the
  well-known timestamp servers (owner decision, 2026-11-13): `http://timestamp.digicert.com/`,
  `http://timestamp.globalsign.com/tsa/r45standard`, `http://timestamp.sectigo.com/`,
  `http://freetsa.org/tsr`, with no other path, port or query (`HTTP_TIMESTAMP_SERVERS` in
  `fetch.rs`, the same list as the PDF editor's `DESKTOP_HTTP_TIMESTAMP_SERVERS` in
  `pki.ts`, which accepts them only for a request the app sends); no credentials in the
  URL; no cookies, `Origin`, `Referer`, `Host`, `Proxy-*` or `Sec-*` headers from the
  page; never a redirect (a 3xx is answered as it is, and `redirect: 'error'` then fails
  as in a browser); at most 32 open at once.
- **Editor frames.** Tauri gives its IPC entry point to the main frame only. An editor
  frame of the app's own origin uses the top window's (`isDesktopFrame()`): its platform
  gets `network.fetch`, and nothing else (no keychain: only the shell reads and writes
  the remembered AI configuration, [ai.md](ai.md), Keys stay in the shell; no file
  pickers, no file commands). A same-origin frame could reach the top window's IPC anyway; a frame of
  another origin cannot, and gets neither.
- **Errors.** A request that cannot be sent fails like a browser's network error
  (`TypeError: Failed to fetch`); the AI panel then says the provider could not be
  reached, without mentioning CORS, which does not apply here.

## Acceptance (test names)

Rust (`cargo test` in `apps/desktop/src-tauri`):
`requests_go_only_to_https_or_local_http_without_credentials`,
`http_goes_only_to_the_well_known_timestamp_servers`,
`the_page_cannot_set_connection_or_identity_headers`,
`a_response_streams_back_in_pieces_and_its_request_is_closed_at_the_end`,
`a_redirect_is_answered_not_followed`, `canceling_ends_a_body_that_is_still_streaming`,
`refused_urls_and_ids_send_nothing`,
`a_get_without_a_body_lists_a_custom_endpoints_models_and_other_methods_are_refused`.

Platform (`packages/platform/tests/tauri-ai.test.ts`):
`sends the request through the app and streams the body piece by piece`,
`sends a GET without a body, as Test connection lists a custom endpoint’s models`,
`refuses a Request object rather than send it without its method, headers or body`,
`sends a byte body as it is, as a PDF timestamp request needs`,
`cancels in the app when the signal aborts, before or while the body streams`,
`fails on a redirect like a browser asked not to follow one, and on an unreachable host`,
`an editor frame uses the app through its top window's IPC, a browser frame does not`.

PDF (`apps/pdf/tests/engine/signAdvanced.test.ts`):
`sends the timestamp request through the host's fetch when it has one`;
`apps/pdf/tests/engine/timestamp-servers.test.ts`: `the desktop app sends to exactly the
well-known http servers`, `the web app refuses every http timestamp server before any
request`, `the desktop app's request check lists the same servers`.

AI (`packages/ai-web/tests/desktop-ai.test.ts`):
`an unreachable provider is reported without the browser or CORS on the desktop`;
`packages/ai-web/tests/provider-problems.test.ts`: `a fixed provider’s answer is let go, so
the desktop app closes its request`.

Smoke test (2026-10-17, Linux, a nested Xephyr display, this CSP): the app starts; a
design from a library template opens with its pictures and fonts; the bridge answers
`live status`, `templates_search` and `document_new`; a chat in the shell reaches a fake
provider on `http://127.0.0.1` through the app (no `Origin` header), and so does the
decision `template_search` asks from inside the Design editor's frame; with the provider
stopped, the panel says it could not be reached without mentioning CORS; a normal quit
removes the endpoint's files.
