# Cloud storage (Google Drive first): Beta design plan

Status: plan for review, 2026-12-10. Read-only research; nothing in the repository changed.
Source line: TODO.md:1146 (owner, 2026-11-23: Beta).

## One-page summary

**What.** File › Open from Google Drive, File › Save to Google Drive, and Ctrl/⌘S writing
back to the Drive file a tab came from, on the web and in the desktop app. Static and
front-end only: no GladOffice server ever sees a token or a byte of the user's files.
OneDrive and Dropbox follow on the same provider interface; GitHub and MEGA stay second wave.

**The six findings that shape the design.**

1. **Our page is cross-origin isolated** (`apps/web/public/_headers`: COOP `same-origin`,
   COEP `require-corp`, needed for LibreOffice's `SharedArrayBuffer`). That breaks both
   of Google's in-page tools: the Picker is a `docs.google.com` iframe that sends no
   CORP/COEP, and Google Identity Services' popup token client needs `window.opener`,
   which COOP `same-origin` cuts. Google's Picker script would also be third-party code
   on the app's origin (CSP `script-src 'self'`; AGENTS.md "Outside content never runs on
   the app's origin"). **Design:** a small static **helper site of our own,
   `drive.gladoffice.com`** (Cloudflare Pages, like the font and template sites, no COEP),
   opened in a popup by the user's click. It runs the Google sign-in and the Picker and
   then navigates to a return page on the app's own origin, which hands the result to
   the app tab over a same-origin `BroadcastChannel` and closes. No Google code ever
   runs on the app origin.
2. **No refresh token in the browser.** Google gives a pure browser app (Web application
   client, no secret) only short-lived access tokens (`expires_in` about 3,600 s) through
   the token model, and Google says each new token needs a user gesture. The code model
   is meant for a backend, and a 2025 test shows the Web client's token endpoint refusing
   PKCE without the secret. A Save after the hour opens the same popup again; with
   consent already given it closes itself at once. The desktop app uses a **Desktop app
   client with PKCE and a loopback redirect**, which always gets a refresh token (kept in
   the system keychain, as the AI key is), and Google's newer **desktop Picker**
   (`trigger_onepick=true` on the authorisation URL in the system browser), which needs
   no API key and no embedded page.
3. **Scope `drive.file` only, plus the Picker.** `drive.file` is a non-sensitive scope:
   no scope review, no CASA security assessment, only **brand verification** (name,
   logo, home page, privacy policy on a verified domain). The Picker grants per-file
   access to what the user picks. Our own file browser cannot list the user's other
   files under `drive.file`; it can list only the files GladOffice opened or made, so
   the Picker is required for opening, and our own list is "Recent from Drive".
4. **Conflicts:** Drive v3 has no `If-Match` precondition on update. We read
   `headRevisionId` (and `md5Checksum`, `modifiedTime`) at open and before every write;
   a mismatch shows "Changed in Google Drive since you opened it" with Save a copy /
   Replace / Cancel. The remaining race is a few hundred milliseconds, accepted.
5. **Uploads** use the resumable protocol (chunks of 8 MiB, a multiple of 256 KiB) for
   anything over 5 MiB, resumed after a dropped connection; our 128 MiB open limit
   bounds the size. Downloads use `alt=media` with a progress bar.
6. **Cost:** none. The Drive API's Standard Tier is free and never billed (the Scaled
   Tier charges from 2027-04-01 apply only to projects with a linked billing account,
   which we will not link). Brand verification is free; review usually takes 2–3
   business days. Only the owner's time: a Google Cloud project, the
   OAuth consent screen, Search Console verification of `gladoffice.com`, the client ids
   and a restricted Picker API key.

**AGENTS.md fit.** A Drive connection is a new allowed outgoing request of the same kind
as the AI provider: made only to the user's own storage, only after the user presses
Connect, Open from Google Drive, Save to Google Drive or Save on a Drive tab. Nothing is
sent at startup, on autosave, or by recovery copies, which stay on the device. Proposed
wording is in "Owner decisions" (AGENTS.md needs the owner's approval of exact text).

**Phases** (agent time): 0 owner set-up and spec (Google verification runs in parallel);
1 core package and mocked tests (~1 day); 2 web UI, helper site, save model (~2 days);
3 desktop loopback (~1 day); 4 privacy page, help, translations via Dot; 5 OneDrive;
6 Dropbox. Parity: Drive stays off the CLI and MCP, on the parity allowlist with a reason.

**Owner decisions needed** (D1–D10 below): AGENTS.md wording; the helper subdomain; no
token server; token kept in memory only on the web; conflict choices; Recent from Drive
on Home; CLI allowlist; order of OneDrive and Dropbox; who registers and verifies the
Google project; a 5 MiB web upload limit if browsers cannot resume uploads.

---

## 1. Where it fits the rules

- **AGENTS.md, No third-party requests at runtime.** Allowed today: the AI provider after
  the user configures it and presses a button; embeds after Preview; Cisco's OpenH264 in
  the Linux app. Drive joins as "the user's own cloud storage, only after they connect it
  and press Open from, Save to, or Save on a file they opened from it". What must be
  user-triggered, exactly:
  - loading the helper page and Google's sign-in (Connect, or the first Open from/Save to);
  - every Drive API call: listing Recent from Drive (only when the user opens that list),
    download on open, metadata check and upload on Save;
  - re-sign-in after the token expires (a popup needs a user gesture anyway).
    Not allowed: refreshing on a timer, checking for remote changes in the background,
    writing on autosave, prefetching Google scripts, showing Drive thumbnails on Home
    before the user opens the Drive list.
- **architecture.md, Outside content.** File bytes from Drive are opened like a local
  file (same parsers, same 128 MiB and package checks). No Google markup or script
  enters an app page: the Picker and sign-in live on `drive.gladoffice.com`, a page of
  ours whose CSP allows Google's hosts and nothing else.
- **architecture.md, Connections narrowed at startup.** The shell's `connect-src` meta
  cannot be widened after start, and a user connecting mid-session would need a reload.
  Drive calls therefore run in a dedicated module worker
  (`cloud-drive.worker`, served from `'self'`), whose policy comes from its own response
  header: one `_headers` rule gives that file `connect-src https://www.googleapis.com`
  and nothing else. The page's meta stays as narrow as today. This also keeps large
  uploads off the main thread. (Alternative: add `https://www.googleapis.com` to the
  meta when a stored "Drive connected" flag is set, and say "reload to finish" after the
  first connect. Simpler, worse UX; listed as D4b.)
- **Desktop (desktop-network.md).** The webview's CSP stays closed: every Drive request
  goes through the Rust `fetch_send` path, with `www.googleapis.com`,
  `oauth2.googleapis.com` added to its table with a line saying why.
- **Save state (shell.md › Save state).** A Drive file is one more kind of `own` target:
  `own = { provider: 'gdrive', fileId, name, format, headRevisionId, account }`. Save and
  Save As in the same format are `own`; another format is a `copy` (a new Drive file in
  the same folder, the Drive parent kept in the record); adopt rules unchanged.
  `savedRev` moves only after Drive answers 200 with the new `headRevisionId`.
  Recovery copies remain local and keep working offline; a recovery copy is removed only
  when `copiedRev <= savedRev`, as today.

## 2. Sign-in

### Web (static site)

- **Client:** one OAuth client of type _Web application_, authorised JavaScript origin
  and redirect `https://drive.gladoffice.com`. Self-hosted builds set
  `GLADOFFICE_GOOGLE_CLIENT_ID` (and `GLADOFFICE_DRIVE_HELPER_URL`); without them the
  feature is hidden, like an unconfigured AI provider.
- **Flow:** user click → `window.open(helper/connect?nonce=…)` (the app keeps the nonce
  in memory). The helper page runs Google's token model (GIS `initTokenClient`, or a
  plain `response_type=token` redirect to `accounts.google.com`, which avoids loading
  any Google script for sign-in; choose after the spike) with `scope=drive.file`,
  `include_granted_scopes=false`, `login_hint` of the connected account. On success it
  navigates to `https://<app>/cloud-return.html#…` with token, expiry, account and nonce;
  the return page (our code, hashed script) posts them on `BroadcastChannel
('gladoffice-cloud')`, clears its own address and closes. The shell accepts only a
  message with its pending nonce, once.
- **Why not code + PKCE on the web:** Google's token endpoint wants the client secret for
  a Web application client, PKCE or not, and a secret in a static page is public. A
  Desktop-type client would exchange without a real secret but allows only loopback
  redirects. A token-exchange Worker of ours that holds the secret would give refresh
  tokens, but makes GladOffice a server that sees every user's tokens: against the
  "static and front-end only" decision (D3).
- **Token storage (web):** in the shell's module state only (like the AI key, "Keys stay
  in the shell"), never in IndexedDB, `localStorage` or an editor frame. After a reload
  the first Drive action re-opens the popup, which closes itself when consent exists.
  Stored on the device: the account's e-mail and Google id (for `login_hint` and the
  "Connected as" line), and each Drive file's record in Recent files. Disconnect revokes
  the token (`https://oauth2.googleapis.com/revoke`) and deletes those records.
- **Expiry:** a 401 or a token within 2 minutes of expiry on a user action → the popup,
  then the action continues. A popup the browser blocked shows a one-line message with a
  "Sign in to Google Drive" button (a fresh gesture).

### Desktop (Tauri)

- A _Desktop app_ client (its "secret" is not secret by Google's own definition and may
  ship in the binary), PKCE S256, redirect `http://127.0.0.1:<random port>/` served by a
  one-shot Rust listener (accepts one request, checks `state`, 5-minute timeout, answers a
  plain "You can close this tab" page). The system browser does the sign-in, so the
  user's Google session and passkeys work.
- Refresh token in the system keychain (`keyring`, as the AI key; mobile: secure
  storage). Token refresh and every Drive call go through Rust `fetch_send`; the webview
  never holds the refresh token.
- Picker on desktop: Google's desktop/mobile Picker. The app opens the authorisation URL
  in the system browser with `scope=drive.file`, `prompt=consent`, `trigger_onepick=true`
  (plus `allow_multiple`, `mimetypes`, `allow_folder_selection` for Save to). The
  redirect returns `picked_file_ids` and a fresh `code`, which the app exchanges for
  tokens. Google's page does not say whether a loopback redirect is accepted here, so
  this needs a spike. Fallback: the system browser opens the web helper's pick page,
  which redirects the picked ids to the loopback listener.
- Google's docs call the Desktop client's secret optional, but 2025–2026 reports show the
  exchange refusing without it. Ship it in the binary (Google: "not treated as a
  secret").
- Note: while the app's OAuth consent screen is in "Testing" status, refresh tokens
  expire after 7 days; production status removes that.

## 3. Scope and Google's review

- **Scope:** `https://www.googleapis.com/auth/drive.file` only (non-sensitive), plus
  `openid email` for the "Connected as" line (optional; drop if the owner wants no
  identity at all and show "Connected" only — D-minor).
- **Picker:** needs the scope above, an API key restricted to the Picker API and to the
  helper's referrer and `https://docs.google.com/*` (the Picker's own frame sends the
  key; without it Google answers "API developer key is invalid"), and
  `setAppId(<project number>)` so picked files are granted to our
  client. Views: Docs/Sheets/Slides of our MIME types, "Upload" view on, and a folder view
  for Save to (choose a folder, then we create the file there).
- **Google-format files** (native Google Docs/Sheets/Slides): open through `files.export`
  to DOCX/XLSX/PPTX; Save goes to a new Office file next to it (a `copy`), never over the
  Google file. Shown once, in the tab's notice.
- **What Google reviews (brand verification, non-sensitive scopes):** app name, logo,
  support e-mail, home page on an authorised domain that explains what the app does with
  Google data, a privacy policy on the same domain, domain ownership in Google Search
  Console, developer contact. No demo video, no scope justification, no CASA (those are
  for sensitive/restricted scopes such as `drive` or `drive.readonly`, which is why our
  own full browser is out). An automated check takes minutes, manual review usually 2–3
  business days, and a pass must be published within 7 days. Free.
- **Unverified meanwhile:** the "unverified app" warning and a 100-user cap apply to
  sensitive/restricted scopes; with only non-sensitive scopes the app still works
  unverified but shows no logo or name. Plan: verify before Beta ships.
- **User Data Policy:** the privacy page must carry Google's "Limited Use" disclosure
  sentence and say exactly what is accessed, why, and that nothing is stored on our
  servers.

## 4. Open, Save, conflicts, offline, large files

- **Open from Google Drive** → helper Picker (multi-select allowed, as Open) → ids →
  worker: `files.get(fields=id,name,mimeType,size,md5Checksum,headRevisionId,
modifiedTime,parents,capabilities/canEdit)` → `alt=media` download with progress (or
  `export` for Google formats) → the shell's normal open path. A file without
  `canEdit` opens with `saveAsFirst` (read-only in Drive: Save asks where).
- **Save (own Drive target):** capture → worker: `files.get(headRevisionId,…)` →
  compare with the record → `files.update` media upload (simple under 5 MiB, resumable
  above) → new `headRevisionId` stored → `saved({rev, captureId})`.
- **Save to Google Drive** (Save As): helper folder picker → `files.create` in that
  folder with the chosen name, extension kept (shell rule "Renaming is not converting").
- **If-Match:** v3 documents no precondition (the File resource has no `etag`), though
  the CORS preflight allows an `if-match` header. One spike call on a scratch file
  decides whether a 412 comes back; if it does, send it too. The revision check stays.
- **Conflict:** remote `headRevisionId` (or `version` for files without one) differs → dialog "{name} changed in Google Drive
  since you opened it." **Save as a copy** (default; `{name} (copy)` in the same folder),
  **Replace** (writes over; Drive keeps the old one in version history, which the dialog
  says), **Cancel**. Trashed or deleted (404, `trashed: true`) → "no longer in Google
  Drive" with Save to Google Drive / Save on this device.
- **Offline / failure:** a write that fails leaves the tab unsaved and says "Not saved
  to Google Drive: no connection. Your changes are kept on this device." with **Try
  again** and **Save a copy on this device**. Recovery copies cover a closed tab or a
  crash as today; a restored tab keeps its Drive `own` and its stale `headRevisionId`, so
  the conflict check protects the remote file. No background sync, no offline queue
  (a queue would write without a user action).
- **Resumable upload:** `POST …/upload/drive/v3/files/{id}?uploadType=resumable` →
  session URI (kept in worker memory only) → `PUT` 8 MiB chunks with `Content-Range`;
  308 → next chunk; network error → `PUT` with `bytes */total` to learn the offset and
  continue (3 tries, back-off); 404/410 on the session → start again (sessions live a
  week). Not verified: whether a browser can read the `Location` header (the session
  URI) of a successful start; an error response did not expose it. Spike. If it is
  hidden, files up to 5 MiB use multipart and larger ones need D10. Cancel aborts the
  session. Progress uses the shell's existing save progress.
- **Rate limits:** 403/429 `rateLimitExceeded`/`userRateLimitExceeded` → exponential
  back-off with jitter, at most 4 tries, then the failure message.
- **Same file in several windows** (shell.md): the same-file lock keys a Drive file by
  `gdrive:<fileId>`.

## 5. UI placement

- **Settings › Cloud storage:** Google Drive row: Connect / "Connected as x@y" /
  Disconnect, one sentence on what is sent and when, a link to the privacy page.
  Hidden when the build has no client id.
- **File menu (shared editor File menu and the Open dialog):** "Open from Google Drive…"
  below Open; "Save to Google Drive…" below Save As. Ctrl/⌘S on a Drive tab writes back.
  The tab's tooltip and title line show "Google Drive" as the location.
- **Home:** the Open card gets "Google Drive" next to Open file. Recent files show Drive
  files with a small cloud mark; opening one with no token opens the popup. A "Recent
  from Drive" list (files GladOffice opened or made, `files.list` under `drive.file`)
  only after the user opens it (D6).
- **Phone shell:** the same two menu items; the helper popup works as a new tab.
- No AI controls involved. Every string gets a key; all translation goes to Dot
  (sizeable) or the Codex/Sonnet fallback per AGENTS.md.

## 6. Code shape (one core, thin shells)

- New package `packages/cloud-storage` (core, no UI, no browser globals beyond `fetch`
  injected): `CloudProvider { pickOpen, pickFolder (via the host), read, metadata,
write(fileId, bytes, expectedRevision), create(parent, name, bytes), revoke }`, the
  resumable uploader, the conflict check, the Drive provider. Fetch and token are
  injected, so the worker, Rust-backed desktop fetch and tests share it.
- `packages/platform`: a `CloudFileHandle` that satisfies the shell's file record
  (`own` gains a `provider` form; ids stay opaque, never URLs or paths).
- `apps/web`: the worker, `cloud-return.html`, Settings row, menu items, conflict and
  failure dialogs (the shell's own dialogs). Lazy: nothing loads until the first Drive
  action (`onUseAfterOpen` tier); no first-open budget changes.
- `apps/drive-helper` (static, tiny): connect and pick pages, its own CSP
  (`script-src` self + Google's hosts the Picker needs, `frame-src` Google's,
  `connect-src` Google's), deployed with the site.
- `apps/desktop/src-tauri`: loopback listener, keychain entries, host list in
  `fetch_send`.

## 7. Agent, CLI and MCP parity

Proposed: not offered, on the parity allowlist (`notOffered` in
`packages/cli/tests/headless-parity.json`, `file:cloud-*`), reason: "storage transport
and account session, not a document operation; it holds the user's Google token, which is
never offered to an AI (secrets, owner decision 2026-12-07); outside agents use the
user's own Drive tools or a synced folder, and the CLI reads and writes local paths".
The in-app assistant never opens or saves Drive files by itself; its edits reach Drive
only when the user saves. If the owner wants CLI parity later: `gladoffice drive
open|save` reusing `packages/cloud-storage` with the Desktop client and a loopback sign-in
(about half a day).

## 8. Test plan (mocked API; no test touches Google)

Unit (`packages/cloud-storage`, Vitest, injected fetch):

- `a Drive save sends the bytes and stores the new head revision`
- `a save whose remote revision changed asks before writing`
- `a resumable upload continues from the offset Drive reports after a dropped chunk`
- `a resumable session that expired starts again from zero`
- `a rate-limited request backs off and gives up after four tries`
- `an expired token asks for sign-in once and then finishes the action`
- `a Google Docs file opens through export and saves as a copy`
- `a trashed file is reported as gone, never overwritten`
  Shell (`apps/web/tests`):
- `a Drive tab is saved only after Drive confirms the write`
- `an edit made while a Drive save writes keeps the tab unsaved`
- `a failed Drive save keeps the tab unsaved and offers a local copy`
- `a recovered Drive tab still checks the remote revision before writing`
- `the return page accepts only the pending nonce, once`
- `nothing contacts Google before the user presses a Drive control` (request log at
  startup, Home, open, autosave and recovery: no Google host)
- `Disconnect revokes the token and forgets the Drive records`
- `the Drive controls are hidden when the build has no client id`
  Headers/CSP: `only the Drive worker may connect to googleapis` (static-headers test),
  `the helper site's policy names only Google's sign-in and Picker hosts`.
  E2E (Chromium first, then Firefox/WebKit): a fake Google on a local port (fake
  `accounts` authorise page that redirects with a token, fake Drive v3 with revisions,
  resumable sessions and fault injection, fake picker page), selected only by test-build
  variables `GLADOFFICE_GOOGLE_AUTH_URL` / `GLADOFFICE_GOOGLE_API_URL`:
  `open from Drive, edit, Ctrl+S writes back`, `a conflict offers a copy`, `offline save
keeps changes and Try again succeeds`, `an upload of 60 MB resumes after a cut`.
  Desktop (Rust): `loopback_accepts_one_request_with_matching_state`,
  `loopback_times_out_and_frees_the_port`, `refresh_token_stays_in_the_keychain`.
  Manual before release (owner, real Google test account): sign-in, Picker, open DOCX/XLSX/
  PPTX/native Google Doc, save, conflict from a second browser, revoke from Google account.

## 9. Later providers

- **OneDrive:** MSAL.js SPA (auth code + PKCE, no secret; SPA refresh tokens valid 24 h,
  so the hourly popup is rarer), Graph API with CORS, OneDrive File Picker v8 (an
  iframe/popup from OneDrive: same COEP issue, so it also runs on the helper site).
  Owner steps: Entra app registration (multitenant + personal accounts), publisher
  verification (needs a free Microsoft Partner Network id), scope `Files.ReadWrite`
  (`Files.ReadWrite.AppFolder` is too narrow for opening existing files). Picker v8
  itself wants a SharePoint-resource token (`OneDrive.ReadWrite` for personal accounts,
  `MyFiles.Read`/`AllSites.Read` plus the ReadWrite variants for work accounts), a second
  token besides the Graph one. Conflicts via
  the driveItem `eTag` and `@microsoft.graph.conflictBehavior` / `If-Match` (Graph
  supports it), uploads via upload sessions. ~2 days on the same interface.
- **Dropbox:** OAuth PKCE in the browser with `token_access_type=offline` gives a
  refresh token without a secret. No per-file scope: either the App folder (least
  privilege, cannot open the user's other files) or full Dropbox
  (`files.content.read/write`). Development status allows 500 users; after the 50th
  link the app has two weeks to apply for and pass production review, or it can link no
  new users. Our own
  browser works (`list_folder`); the Chooser drop-in is third-party script, so not on
  the app origin. Conflicts via `rev` with `mode: update`. ~2 days.
- **GitHub, MEGA:** second wave as in TODO.md; GitHub's token endpoint sends no CORS
  headers (to re-verify), so the fine-grained token the user pastes stays the plan.

## 10. Owner decisions

- **D1 AGENTS.md wording** (needs approval of exact text). Proposed addition to "No
  third-party requests at runtime", after the AI provider clause: "…and the user's own
  cloud storage (Google Drive first), only after they connect it in Settings or press
  Open from, Save to, or Save on a file opened from it; tokens stay on the user's device."
  And to architecture.md, Connections narrowed at startup, the Drive worker rule.
- **D2 Helper site** `drive.gladoffice.com` (static, numbered like `font0` if preferred:
  `cloud0.gladoffice.com`). Recommended: yes; it is the only way the Picker and Google's
  sign-in work with our cross-origin isolation.
- **D3 No token server.** Recommended: no server; accept the hourly re-sign-in popup on
  the web (silent when consent exists). Alternative: a Cloudflare Worker that holds the
  secret and issues refresh tokens (sees every token; breaks "static only").
- **D4 Token kept in memory only on the web** (re-sign-in after a reload). Alternative:
  remember for the session in `sessionStorage`. Recommended: memory only.
  **D4b** Drive worker with its own CSP (recommended) vs a reload after the first connect.
- **D5 Conflict choices:** Save as a copy (default) / Replace / Cancel.
- **D6 Home:** Drive button in the Open card and Recent files marks; "Recent from Drive"
  list on request only. Per "Ask before extra UI", nothing more.
- **D7 CLI/MCP:** allowlist with the reason in section 7.
- **D8 Order:** Google Drive in Beta first, OneDrive next, Dropbox after; second wave
  only when asked.
- **D9 Owner steps:** create the Google Cloud project "GladOffice", OAuth consent screen
  (External, production), Search Console verification of `gladoffice.com`, privacy page
  text approved, Web and Desktop client ids, Picker API key with referrer restriction,
  submit brand verification early (it gates the logo and name on the consent screen).
  While the consent screen is in Testing, desktop refresh tokens last 7 days, so move it
  to production before Beta.
- **D10 Large uploads on the web**, if a browser cannot read the resumable session URI:
  limit web saves to Drive to 5 MiB with a clear message (the desktop app has no limit),
  or run a tiny upload relay (rejected by D3). Decide after the spike.

## 11. Risks and spikes (first half-day of phase 1)

- Picker inside the helper popup: confirm it loads and grants files with a token and
  `setAppId` in Chrome, Firefox and Safari with third-party cookies blocked (the Picker
  frame is `docs.google.com` inside `drive.gladoffice.com`).
- GIS token model in a top-level popup page vs a plain `response_type=token` redirect:
  pick the one that works in all three engines and needs no Google script for sign-in.
- `BroadcastChannel` from the return page to the app tab in Safari (partitioning: both
  are top-level same-origin, so expected to work).
- The worker's own CSP header on Cloudflare Pages (rule for one hashed file name) and in
  `vite preview`.

## Sources (checked 2026-12-10)

- Authorisation models, no refresh token in the token model, a gesture per token:
  https://developers.google.com/identity/oauth2/web/guides/choose-authorization-model,
  https://developers.google.com/identity/oauth2/web/guides/migration-to-gis
- Web client refusing PKCE without its secret (community test, 2025):
  https://ktaka.blog.ccmp.jp/2025/07/oogle-oauth2-and-pkce-understanding.html
- Installed apps, loopback, PKCE, refresh tokens, 7-day Testing limit:
  https://developers.google.com/identity/protocols/oauth2/native-app,
  https://developers.google.com/identity/protocols/oauth2
- Scope classes: https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- Web Picker: https://developers.google.com/workspace/drive/picker/guides/web-picker;
  desktop Picker: https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker
- Verification: https://support.google.com/cloud/answer/13463073,
  https://support.google.com/cloud/answer/13464321,
  https://support.google.com/cloud/answer/13463817,
  https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification
- Uploads: https://developers.google.com/workspace/drive/api/guides/manage-uploads; File
  resource: https://developers.google.com/workspace/drive/api/reference/rest/v3/files;
  open If-Match question:
  https://discuss.google.dev/t/drive-api-v3-supported-if-match-contract-for-media-only-file-replacement/410305
- Quotas and pricing: https://developers.google.com/workspace/drive/api/guides/limits,
  https://developers.google.com/workspace/guides/quota-pricing
- CORS: measured with curl preflights on 2026-12-10 (the token, upload and Drive
  endpoints echo any origin and allow PATCH, PUT and `if-match`).
- Microsoft: https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow,
  https://learn.microsoft.com/en-us/onedrive/developer/controls/file-pickers/
- Dropbox: https://docs.dropboxapi.com/dropbox-api/docs/oauth,
  https://docs.dropboxapi.com/dropbox-api/docs/developer-resources/developer-guide
