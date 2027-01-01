<!-- SPDX-License-Identifier: Apache-2.0 -->

# Cloud storage

Beta. Open from and save to the user's own cloud storage, Google Drive first (decision
2026-12-31; the design and its sources: `docs/research/beta-plans/cloud-storage.md`). On the
web and in the desktop app (7), not in the mobile app. GladOffice has no server in this: the
page talks to Google, and no one else sees a token or a byte of a file.

Size budget of the first version: 1,300 lines of product code, the dictionaries aside; the desktop
part: 400 more.

## 1. Switched off without a client id

The web build has the feature only when `GLADOFFICE_GOOGLE_CLIENT_ID` and
`GLADOFFICE_GOOGLE_PICKER_KEY` are set (`apps/web/config/cloud-storage.ts`), the desktop app's
build (`GLADOFFICE_MODELS_URL`) only with `GLADOFFICE_GOOGLE_DESKTOP_CLIENT_ID` and
`GLADOFFICE_GOOGLE_DESKTOP_CLIENT_SECRET`. Without them `CLOUD_STORAGE`
(`@gladoffice/platform/cloud-build`) is `null` and the build folds it: no menu row, no worker, no page, no line in `_headers`, no request. On the web the page also has to be on the
site the build names, as Google sends its answer there: on any other address the controls stay
hidden.

| Variable                                                                                  | What                                                         | Default                         |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------- |
| `GLADOFFICE_GOOGLE_CLIENT_ID`                                                             | the OAuth client of type Web application                     | none: off                       |
| `GLADOFFICE_GOOGLE_PICKER_KEY`                                                            | the Picker's API key, restricted to the helper site          | none: off                       |
| `GLADOFFICE_GOOGLE_DESKTOP_CLIENT_ID`                                                     | the OAuth client of type Desktop app                         | none: off                       |
| `GLADOFFICE_GOOGLE_DESKTOP_CLIENT_SECRET`                                                 | its secret, which every copy of the app carries (7)          | none: off                       |
| `GLADOFFICE_DRIVE_HELPER_URL`                                                             | the helper site                                              | `drive.` before the site's host |
| `GLADOFFICE_SITE_URL`                                                                     | the app's own address, where the sign-in's answer comes back | `https://gladoffice.com/`       |
| `GLADOFFICE_GOOGLE_API_URL`, `GLADOFFICE_GOOGLE_AUTH_URL`, `GLADOFFICE_GOOGLE_PICKER_URL` | a fake Google, for tests                                     | Google's                        |

## 2. What the user does

- **Open from Google Drive…**: under Open… in every File menu, in the + menu, and in the command
  palette. A Google window opens for the sign-in and Google's file picker; the picked files open
  in tabs.
- **Save to Google Drive…**: under Save As… in the File menu, and in the command palette. It is a
  Save As (type first, where there is one): the shell asks My Drive or a folder (Google's picker).
  The tab then has the Drive file as its own.
- **Save** (Ctrl+S) on such a tab writes back to Drive.
- A **recent file** that is in Drive opens as Drive has it now; when it cannot be read (no
  connection, sign-in closed) the copy kept on this device opens and the shell says so.

On the web the sign-in is forgotten when the page is reloaded, in the desktop app it is kept (7); the
access itself is taken back on the Google
account's own page (Third-party apps and services).

Requests to Google start only from these. Nothing is sent at startup, when a session is restored,
on a timer, by a recovery copy, for a thumbnail or by an AI: an AI's save of a Drive tab is
refused ("ask the user to save it"), and an AI's opening of a recent file gives the kept copy.

## 3. How it is built

- `packages/cloud-storage` (core, no DOM): `CloudProvider` (`read`, `write`), `CloudError` with a
  reason, and `googleDrive()`, Drive v3 over an injected `fetch`. OneDrive and Dropbox are another
  `CloudProvider`.
- `packages/platform/src/cloud-handle.ts`: a Drive file is a file handle like one on disk, so Save
  state, Recent files, version history, recovery and the same-file lock work as for any file
  (shell.md, Save state). It is `writeOnly`: nothing in the background ever reads it. The handles
  store keeps the provider, the file's id, its name and its type; never a token.
- `apps/web/src/cloud/`: the shell's side, loaded on first use: the sign-in (`session.ts`), the
  worker that talks to Google (`drive.worker.ts`, one per call, ended when it is cancelled), the
  commands and questions (`shell.ts`).
- `apps/web/src/cloud/pages/`: the helper site's page and the return page, bundled by the build
  (`dist-drive/`, `dist/cloud-return.html`).

**Why a helper site.** The app is cross-origin isolated (COOP `same-origin`, COEP
`require-corp`), which Google's Picker frame does not survive, and Google's script may not run on
the app's origin (AGENTS.md, Outside content). `drive.gladoffice.com` is a page of ours of its own
origin, without isolation, whose policy names Google's hosts. It holds no data.

**The way of a sign-in.**

1. The user's click opens a window on the helper with the wish (`sign-in`, `open`, `folder`) and
   a nonce, a random value the shell keeps in memory.
2. The helper goes on to Google's sign-in (`response_type=token`, scope `drive.file` only) with a
   `state` of its own; Google comes back with a token, valid for an hour. The helper drops an
   answer whose `state` is not the one it sent.
3. For `open` and `folder` the helper shows the Picker.
4. The helper goes on to `cloud-return.html` on the app's origin, the only address it ever gives a
   token to: it is fixed by the build. That page takes the values out of its address at once and
   hands them over on a `BroadcastChannel` whose name holds the nonce, so no other page can listen.
   The shell takes one answer, checks it, and closes the channel.

A page opened from an isolated page is cut off from it, so the shell cannot see that the user
closed the window: a dialog says to go on there, with Open the window again and Cancel. When the
save took longer than the browser lets a click open a window, the dialog asks for a new click.

**The token** stays in a variable of the shell and goes to the worker with each call. It is never
stored, never in an editor's frame, a log or an error text. After a reload, and after an hour, the
next Drive action opens the window again; with the consent given before it closes by itself.
Google gives a page without a server no longer sign-in.

**The policy.** The page's `connect-src` cannot be widened (architecture.md, Connections narrowed
at startup), and is not: the worker has the policy of its own response, and one rule in `_headers`
lets that file connect to Google's API and nothing else.

## 4. Nothing is lost

- A save is done only when Drive's answer names a revision (`headRevisionId`) and the SHA-256 (or,
  when Drive gives none, the size) of the bytes sent. Until then the tab is unsaved and its
  recovery copy stays.
- **Changed meanwhile.** Before every write the worker reads the file's SHA-256. It must be that
  of the content the tab was last read from or saved to (`SaveOptions.base`, as for a file on
  disk), else nothing is written and the shell asks: Save as a copy (Enter), Replace, or Cancel.
  Drive has no conditional write: a change in the moment between the look and the write is not
  seen, and stays in Drive's own version history.
- **A lost answer.** After a cut upload the worker looks again: when the file already holds the
  bytes, the save is done; else it sends them again, four tries in all, over nothing but what the
  first try found: an edit another person made since is `changed`, after Replace too. A new file
  gets its id when its place is chosen, and keeps it through a new sign-in and Try again, so it
  is never made twice. An edit made here after such a lost answer makes the next save ask: Drive
  holds the save before, which the tab does not know of.
- Files over 5 MiB go up in pieces of 8 MiB, and an upload goes on from the byte Drive has.
- What fails is said with its reason, that the changes are kept on this device, and offers Try
  again and Save As.

| Reason          | When                                                      |
| --------------- | --------------------------------------------------------- |
| `offline`       | no answer                                                 |
| `signed-out`    | 401 twice: the first opens the sign-in and the call again |
| `gone`          | 404, or in the bin                                        |
| `denied`        | 403                                                       |
| `busy`          | 429, a rate limit, 5xx, after four tries                  |
| `full`          | the user's Drive has no room                              |
| `google-format` | a Google document, which has no file to read              |
| `too-large`     | over 5 MiB where the browser hides the upload's address   |
| `unconfirmed`   | Drive answered with other content than was sent           |
| `failed`        | anything else                                             |

## 5. Limits

- Renaming a Drive tab does not rename the file: the next Save asks where, as in a browser for a
  file on disk.
- Google Docs, Sheets and Slides documents do not open (download them as Office files first).
- Several Google accounts: Google asks which one. A file of another account is `gone`.
- The CLI and MCP have no part in it: it is the session of a signed-in person, not a document
  operation, and they read and write files on disk.

## 6. Acceptance

`packages/cloud-storage/tests/drive.test.ts` (against `fake-drive.ts`, an HTTP server on
127.0.0.1 at a port of the system's choice):

- `a save writes the bytes and is confirmed by the new revision`
- `a file changed meanwhile is not written over, and Replace writes it`
- `an upload cut after Drive took it is found done, not sent twice`
- `an edit made after an upload whose answer was lost is not written over`
- `a new file tried again later, under another name too, is still the one file`
- `a change made between two tries is not written over`
- `a new file whose answer is lost is made once`
- `a large file goes on from the byte Drive has after a cut`
- `a browser that hides the upload’s address says so for a large file`
- `an answer that names other content is no save`
- `a sign-in that ran out, a refusal, a full Drive and a missing file each say so`
- `a rate limit is waited out four times, then given up`
- `a Google document and a file in the bin are not read`
- `without its checksum a file is compared by its content`
- `a file whose content is known is not downloaded`

`packages/platform/tests/cloud-handle.test.ts`:

- `a cloud file is stored without functions and comes back whole`
- `a new file keeps its id through a failed save, and is recorded once it is made`
- `an AI reads no cloud file, also where a Save As went elsewhere unrecorded`
- `a file emptied in the cloud opens empty`
- `nothing in the background reads a cloud file`
- `a build that no longer has the cloud opens the kept copy`
- `a local file still opens beside a cloud file`
- `the desktop app keeps a cloud file beside a path`

`packages/cloud-storage/tests/google-sign-in.test.ts`:

- `a code becomes tokens once, with its verifier, and the refresh token renews`
- `an access taken back, no connection and a busy Google are told apart`
- `a sign-in without the Drive permission is none`

`apps/desktop/electron/cloud-sign-in.test.ts`:

- `the browser opens Google’s page and its code comes back to this computer`
- `Google’s picker opens for files and for one folder, and says what was picked`
- `an answer with a wrong state, host, path or method is not heard`
- `a refusal, a cancel, no answer in time and no browser end the wait and free the port`
- `the same sign-in asked for again opens the same page; another one ends it`
- `a sign-in given up while it starts opens no page`

`apps/web/tests/cloud-storage.test.ts` (the shell, the platform, the helper and the core as they
are; Google played):

- `opens through the helper, saves back, and is saved only once Drive confirmed`
- `a cut upload leaves the tab unsaved, its recovery copy kept, and says so`
- `an edit made while the save runs stays unsaved`
- `a file changed in Drive asks; Cancel, a copy and Replace do what they say`
- `a file opened again while its tab has edits still asks before it is replaced`
- `Save to Google Drive makes a file in the chosen folder, which the tab then has`
- `a new file is made once, through a new sign-in and Try again`
- `a type kept as a folder is not offered for Google Drive`
- `a sign-in that ran out opens the window once and the save goes on`,
  `a sign-in given up leaves the tab unsaved and says nothing`
- `the desktop app signs in once in the browser, and after a restart not at all`,
  `an access taken back at Google is forgotten and asked for again`,
  `the desktop app says nothing when the browser is left, and keeps the sign-in offline`
- `a restored tab asks nothing of Google, and its save still compares`
- `a foreign message, a wrong nonce and a second answer change nothing`
- `two files with the same content are two tabs`,
  `a recent file opens as Drive has it now, or its copy when Drive cannot be reached`
- `the File menu offers it, and its rows ask the shell`
- `an AI neither saves a Drive tab nor reads Drive`
- `no token is stored, logged or shown`
- `the helper drops an answer with a wrong state and asks for the one scope only`

`apps/web/tests/cloud-build.test.ts`:

- `without a client id the build has no page, header, worker or menu row of it`
- `only the worker may connect to Google, and the helper names Google’s hosts only`
- `the pages carry the answer to the app’s address only, and no script in their markup`
- `the desktop app’s build has its own client, and neither page nor header`

`e2e/web/cloud-storage.spec.ts`: `without a client id nothing of Google Drive is there`.

## 7. The desktop app

The commands, the questions, the handles and the saves are the web's. What differs is the way to
Google: no helper site, no return page, no worker.

1. The shell makes a PKCE verifier, keeps it, and calls `cloud_sign_in` with its SHA-256 and the
   wish (`apps/web/src/cloud/desktop.ts`).
2. The main process (`apps/desktop/electron/cloud-sign-in.ts`) listens on `127.0.0.1` at a port the
   system chooses and opens Google's sign-in in the system's browser, so the user's own Google session
   and passkeys work. It builds the address itself: Google's page, the scope `drive.file`, a `state`
   of its own. For `open` and `folder` that page goes on to Google's own picker for desktop apps
   (`trigger_onepick`; read on 2026-12-31 at
   developers.google.com/workspace/drive/picker/guides/overview-desktop).
3. The browser comes back to that address with a code and the picked ids. Only a GET with that
   `state`, to that very host and path, is heard, once; the browser shows a line of plain text, and the
   port is closed. Cancel in the app, another sign-in, or ten minutes without an answer close it too.
4. The shell exchanges the code and its verifier for tokens
   (`packages/cloud-storage/src/google-sign-in.ts`).

**The tokens.** The access token stays in a variable of the shell, as on the web. The refresh token
goes into the system's keychain (entry `google-drive-sign-in`), nowhere else on disk. The next access
token comes from it without the user, only when they open or save something in Drive. When Google no
longer takes it (the access was taken back on the Google account's page) it is deleted and the browser
opens; with no connection it stays. Where the keychain keeps nothing, the sign-in lasts until the app
ends. **Clear all data…** deletes it. Google wants the client's secret in the exchange although it calls
it optional for installed apps; every copy of the app carries it, so it protects nothing, and PKCE
does.

**The requests** go through `fetch_send` (desktop-network.md), which for this also sends PUT and PATCH;
the app's own policy stays as closed as it was. Work fully offline stops them and the sign-in. The
address of a large upload is readable here, so files over 5 MiB always go up in pieces.
