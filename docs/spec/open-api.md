<!-- SPDX-License-Identifier: Apache-2.0 -->

# Open in GladOffice from other sites

Another website sends a file to GladOffice, the user edits it, and saving sends it back. There is
no server and no account, and the file never leaves the browser. The guide for those sites is
[docs/developers/open-in-gladoffice.md](../developers/open-in-gladoffice.md).

## 1. What the user sees

1. On the other site the user presses its button. A tab opens at `gladoffice.com/open`, which says
   that it waits for the file from that site.
2. It asks "<site> wants to open <file> in GladOffice", and says that saving sends the edited file
   back to that site. **Open** or **Cancel**.
3. After Open the document opens in a second tab, the app as always. The first tab stays and says
   to keep it open: it is the only link to the other site.
4. Save in the app sends the file back. The tab counts as saved only once the site has said that
   it has the file. If it does not, a notice says why, with **Try again** and **Save As**, and the
   document stays unsaved with its recovery copy.

Save As leaves the site: the document is then a file on this device, as after any Save As.

**A file at an address** (`/open?url=https://…/deck.pptx`): the page names the host and asks
before it downloads anything. The document then has no place to go back to: the first Save asks
where. This half is in the code but **off** (section 6).

## 2. The messages

All with `postMessage`, between the other site's page and `/open`. Every message is an object with
a `type`.

| From       | Message                            | Meaning                                                         |
| ---------- | ---------------------------------- | --------------------------------------------------------------- |
| GladOffice | `{ type: 'ready', version: 1 }`    | `/open` listens. Sent again if the user reloads it              |
| the site   | `{ type: 'open', name, file }`     | one file, a `Blob` or an `ArrayBuffer`; the name has its ending |
| GladOffice | `{ type: 'cancelled' }`            | the user pressed Cancel                                         |
| GladOffice | `{ type: 'save', id, name, file }` | the edited file, a `File`, in the format it came in             |
| the site   | `{ type: 'saved', id }`            | the site has it                                                 |
| the site   | `{ type: 'save-failed', id }`      | it does not; the user is told                                   |

The site opens `/open#from=<its own origin>`. That gives `/open` a named target for `ready`; the part
after `#` is sent to no server. A site that names another origin than its own hears nothing.

## 3. How it is built

- `apps/web/src/open-api/page/`: the page `/open`, bundled on its own by
  `apps/web/config/open-page.ts` into `dist/open.html`, `open.js` and `open.css`. The app loads none
  of it. The desktop and mobile apps' builds have no such page.
- `apps/web/src/open-api/shell.ts`: the app's side, loaded on first use: it fetches the file from
  `/open` and sends a save back to it.
- `packages/platform/src/site-handle.ts`: such a file is a file handle, as one on disk or in Google
  Drive is ([cloud-storage.md](cloud-storage.md), 3), so Save state, Recent files, version history,
  recovery and the same-file lock work as for any file. It is `writeOnly`: nothing reads it back.
  Storage keeps the site's origin, the file's name and the nonce of step 1 below.

**Two tabs, and why.** The app is cross-origin isolated (`Cross-Origin-Opener-Policy: same-origin`),
which cuts the link to the page that opened it. `/open` alone has `unsafe-none` and keeps that link.
The two talk over a `BroadcastChannel`:

1. After Open, `/open` makes a random nonce, listens on the channel named after it, and opens the
   app at `#/sent/<nonce>` with `noopener`.
2. The app asks for the file on that channel, gets it with the site's origin, and takes the nonce
   out of its address.
3. A save goes over the channel to `/open`, which posts it to the site and passes the answer back.

`/open` holds a Web Lock named like the channel. By it the app knows at once that the tab is gone,
and a browser does not put a background tab to sleep that holds one. Without an answer in two
minutes the save has failed.

After a reload of the app, or a restored session, a save still works as long as `/open` is open.

## 4. Threats

| Threat                                                                         | Answer                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any site may send. A file opens without the user wanting it                    | Nothing opens before the user presses Open. Until then the file is not read, named to the app or stored                                                                                                                                       |
| A second file slips in after the consent                                       | One file for each consent: after the first `open` message `/open` takes no other                                                                                                                                                              |
| Another window or a frame of the site speaks for it                            | A message counts only when its `source` is the opener and its `origin` the one in `#from`                                                                                                                                                     |
| The site poses as another                                                      | The page shows the origin the browser gives (`event.origin`), in full and in its ASCII form, never a name the site chose                                                                                                                      |
| The site poses through the file's name                                         | The name is shown as text; control and direction characters and path separators are taken out, and it is cut at 200 characters                                                                                                                |
| The opener goes to another site, which then gets the document                  | Every message names the consented origin as its target; the browser drops it for any other. `'*'` is never used                                                                                                                               |
| A sandboxed or local page (origin `null`) sends                                | Refused: there would be no target to name. Only `https:` origins, and `http:` on this machine for development                                                                                                                                 |
| Clickjacking: `/open` in an invisible frame                                    | `frame-ancestors 'none'`                                                                                                                                                                                                                      |
| The user's double click on the site lands on Open                              | Open and Download can be pressed only 0.7 s after they appear or the page comes to the front, and are never focused by themselves                                                                                                             |
| The opener steers or reads the app's tab                                       | It has a link to `/open` only, which it may close or send elsewhere but not read. The app's tab has no opener                                                                                                                                 |
| `/open` is on the app's origin, so a script in it could read the app's storage | Its own policy: our one script, no inline script, no connection, Trusted Types with no policy. It writes text only and never parses the file                                                                                                  |
| Another page listens in on the channel                                         | Only pages of our own origin can, and the name holds the nonce                                                                                                                                                                                |
| The document leaks through an address, history or a log                        | No content and no file name is ever in an address; `#from` and `#/sent` reach no server                                                                                                                                                       |
| A hostile file                                                                 | It opens the way every file does, with the same checks. This adds none and skips none                                                                                                                                                         |
| An AI sends the user's document out                                            | An AI's save of such a tab is refused, as for Google Drive: only the user's own Save sends                                                                                                                                                    |
| The site claims to have a file it lost                                         | Not ours to know. The app keeps its copy in Recent files and the version history                                                                                                                                                              |
| `?url=` makes the browser ask for something                                    | Only after the user confirms, with the host shown; no cookies, no referrer; a redirect is refused, as it would lead to a host the user did not see; an address with a user name or password is refused; the other server must allow it (CORS) |

## 5. Limits

- No frame embed: a framed app is not cross-origin isolated, and browsers give it storage of its own.
- A site with `Cross-Origin-Opener-Policy: same-origin`, or that opens us with `noopener`, has cut the
  link itself: `/open` says that no site is sending a file. `same-origin-allow-popups` works.
- A file goes back in the format it came in. Where the app cannot write that format, Save asks where
  on the device, as for a file on disk. Renaming the tab does the same.
- When `/open` is closed or reloaded the link is gone for good; the document can be saved with Save As.
- The CLI and MCP have no part in it: they read and write files on disk.

Size: about 450 lines of source without strings and tests.

## 6. The download by address is off

AGENTS.md allows no third-party request at runtime but those it lists, and `/open?url=` is not on
that list. Until it is, `GLADOFFICE_FEATURE_OPEN_URL` is off: the page then ignores `?url=`, the
code for it is not in the build, and the page's policy allows no connection at all.

## 7. Acceptance

`apps/web/tests/open-page.test.ts` (the page):

- `without a site that opened it the page says so and sends nothing`
- `it tells only the named origin that it is ready, and names the site and the file before anything opens`
- `a message from another window, another origin or a second file changes nothing`
- `only https origins and this machine may send`
- `Open can be pressed only after a moment, and Cancel tells the site`
- `Open rests again when the page comes to the front`
- `a file name cannot hide what it is`
- `with downloads off an address is ignored`
- `an address is asked for only after the user agreed, without cookies, and its host is shown`
- `an address with a password, or not https, is refused`

`apps/web/tests/open-api.test.ts` (the page, the shell and the platform as they are; the site played):

- `a sent file opens, and a save is saved only once the site has it`
- `a site that refuses, or a closed page, leaves the tab unsaved and says so`
- `a restored session still saves to the site`
- `an AI does not send to the site`
- `only a file that a tab has is said to go back`
- `an address nobody answers opens nothing`

`packages/platform/tests/site-handle.test.ts`:

- `a sent file is stored without functions and comes back whole`
- `the app’s own platform keeps a sent file, with Google Drive in the build and without`
- `it is never read back, and Save As leaves the site`

`apps/web/tests/open-page-build.test.ts`:

- `only /open keeps the link to its opener, and it may connect nowhere`
- `the desktop and mobile apps have no such page`
- `the build has the download only with its switch`

`e2e/web/open-api.spec.ts`, with the guide's own example page on another origin:
`a site sends a file, and its edit comes back`, `Cancel opens nothing`.
