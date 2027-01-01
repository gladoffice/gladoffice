<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop network access

The desktop app's page talks to nothing but the app itself and our own template, picture
and font sites, whose files the app does not ship (owner decision 2026-11-10;
[desktop.md](desktop.md#what-the-app-carries)). The mobile app has the same commands and
the same CSP ([mobile.md](mobile.md), Templates, pictures and fonts). Every other request
it makes is either to its own content or to the main process through the IPC gate
([desktop-electron.md](desktop-electron.md), Security model); the few requests that must leave
the computer are sent by the app's Rust code on the page's behalf (`fetch_send`,
`fetch_read`, `fetch_cancel` in `apps/desktop/native/core/src/fetch.rs`, called through the
addon), so the page's CSP can close everything else (decided 2026-10-17).

## The CSP's `connect-src`

`connect-src 'self' blob:` and the sites
(`https://tmpl0.gladoffice.com https://img0.gladoffice.com https://img1.gladoffice.com
https://img2.gladoffice.com https://img3.gladoffice.com https://font0.gladoffice.com https://font1.gladoffice.com`), which also appear in `img-src` (pictures) and `font-src`
(fonts). `BASE_CSP` and `siteCsp` in `apps/desktop/scripts/app-web.mjs` make it; the main
process serves it on every `app://` response without Tauri's `ipc:` and
`http://ipc.localhost`, which only the mobile app still uses (`desktopCsp` in
`apps/desktop/electron/serve.ts`). Electron's IPC is no network request and needs no source.

| Source   | Who needs it                                                                                                                                                                            |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'self'` | The app's own files: editor chunks and WASM (`prefetch.ts`, the wasm prefetch worker), the LibreOffice converter (`convert/`), OCR data, PDF faces and subsets, `editor-preload.json`.  |
| `blob:`  | Reading back object URLs the app made itself: pictures and clips not yet saved (artboard export, `inlineBlobImages`; pptx media). The web CSP allows it too; the desktop one lacked it. |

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

The main process, not the page, fetches the update feed and packages from GitHub's release
downloads (`github.com`, which redirects to its download host) through electron-updater,
once a day unless the user chose **Don't check**, and never before the user has answered the
first-run question (owner decisions, 2026-11-10 and 2026-12-10;
[desktop-electron.md](desktop-electron.md#updates)). A downloaded package installs only after
the addon has checked its minisign signature (the `.minisig` asset beside it). It sends no
identifier beyond the app's version in the User-Agent.

## Requests sent by the app

- **What.** `platform.network.fetch` (`desktopFetch` in `@gladoffice/platform`, whose
  code, `desktop-network.ts`, loads with the first request) is a
  `fetch` for POST requests with a text or byte body: the AI providers and decisions
  (`providerFetch()` in `@gladoffice/ai-web`, [ai.md](ai.md#desktop)) and the PDF
  timestamp authority the user names (the PDF editor's `Platform.fetch`, passed to
  `signDocument` as `fetch`); and for GET requests without a body, Test connection's
  model list (a custom endpoint's `/models`, and a fixed provider's model, whose answer
  Test connection lets go so the app closes the request); and for Google Drive
  ([cloud-storage.md](cloud-storage.md), 7), whose uploads are PATCH and PUT requests, a PUT without a
  body asking how much of one arrived. Any other method, a POST or PATCH without
  a body, a GET with one, and a `Request` object (whose own method, headers and body only
  `init` would give) are refused before anything is sent.
- **The wire.** `fetch_send` takes the body as the raw invoke body (empty for a GET) and
  `{ id, url, method, headers }` as a percent-encoded JSON header (`method` `GET`,
  `POST`, `PUT` or `PATCH`, POST when it is missing), sends the request and answers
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
- **Requests to this computer** (security review 2026-12-11, P3-2). Without CORS a page
  script could otherwise read any local service (a dev server, a printer's admin page), so the
  main process (`electron/agent-guard.ts`) sends a request to this computer only to an origin
  (scheme, host and port) the user has allowed in this run. The first request to a new one
  (a local provider's Use these settings, Test connection, or first chat after a start) shows
  a native question naming the origin, Cancel the default (`localTitle`, `localLead`,
  `localWarning` in `native/core/locales`; Allow and Cancel as in the agents' question).
  Allow keeps the origin until the app quits; Cancel refuses the request (the panel says the
  provider could not be reached), and after a Cancel no question opens again until the user
  clicks or presses Enter or Space in the app (a page cannot ask in a loop; Test connection
  again is such a click). One question at a time: a request to another new origin while one
  is open is refused without asking, requests to the origin being asked wait for its answer,
  and at most 32 wait (the addon's own limit), each with its own id. A request cancelled
  while it waits, or whose page reloads meanwhile, is never sent. On this computer means the
  host as the URL parser writes it: `localhost`, a name ending in `.localhost`, `127.0.0.0/8`,
  `0.0.0.0`, `[::1]`, `[::]` and an IPv4-mapped `127.x` or `0.0.0.0`. Work fully offline lets
  only `localhost`, `127.0.0.1` and `[::1]` through, as before. The addon sends every request
  to this computer through a client without the system proxy (`fetch.rs`, `on_this_computer`;
  test `a_request_to_this_computer_never_goes_through_a_proxy`), so a proxy never carries it
  off the machine. A public name whose DNS answer
  is a loopback address is not caught; it can only use HTTPS, which local services seldom
  speak. Tests (`agent-guard.test.ts`): `a request to this computer goes only to an origin the
user allowed in this run`, `after a Cancel only the user’s next input asks again, and only
one question is open at a time`, `a request cancelled while its question is open is never
sent`, `every spelling of this computer counts as this computer`.
- **Editor frames.** An editor frame of the app's own origin reaches the app through the
  top window's `gladofficeDesktop` (`isDesktopFrame()`): its platform
  gets `network.fetch`, and nothing else (no keychain: only the shell reads and writes
  the remembered AI configuration, [ai.md](ai.md), Keys stay in the shell; no file
  pickers, no file commands; the gate refuses the shell's own commands from a frame). A frame
  of another origin cannot reach the top window, and the gate refuses its origin anyway.
- **Errors.** A request that cannot be sent fails like a browser's network error
  (`TypeError: Failed to fetch`); the AI panel then says the provider could not be
  reached, without mentioning CORS, which does not apply here.

## Acceptance (test names)

Rust (`cargo test` in `apps/desktop/native`):
`requests_go_only_to_https_or_local_http_without_credentials`,
`http_goes_only_to_the_well_known_timestamp_servers`,
`the_page_cannot_set_connection_or_identity_headers`,
`a_response_streams_back_in_pieces_and_its_request_is_closed_at_the_end`,
`a_redirect_is_answered_not_followed`, `canceling_ends_a_body_that_is_still_streaming`,
`refused_urls_and_ids_send_nothing`,
`a_get_without_a_body_lists_a_custom_endpoints_models_and_other_methods_are_refused`,
`put_and_patch_are_sent_and_an_unfinished_upload_is_answered`.

Platform (`packages/platform/tests/desktop-ai.test.ts`):
`sends the request through the app and streams the body piece by piece`,
`sends a GET without a body, as Test connection lists a custom endpoint’s models`,
`sends the PUT and PATCH of an upload to Google Drive, a Blob and an empty PUT too`,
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
