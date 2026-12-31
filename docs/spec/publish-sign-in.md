<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sign in to publish

Beta. In the desktop app and the CLI a person signs in with GitHub or Cloudflare once, in their own
browser, in place of making and pasting an access token (decision 2026-12-31). The sign-in serves
[publishing a website](publish-site.md) and the [content of websites](site-content.md). There is no
server of ours: the user's computer talks to the service. The web app has no sign-in, as neither
service gives a web page a token without a server; there the token stays, with a page at GitHub that is
filled in already.

"Use an access token instead" stays everywhere. A build without the client ids (1) has no sign-in, and
everything is as before.

Size budget: 900 lines of product code without tests and the dictionary.

## 1. The two registrations

`SIGN_IN_CLIENTS` (`packages/cloud-storage/src/sign-in-clients.ts`) has the ids. They are public, and
there is no secret: none could be kept in a program everybody has. An empty id turns that service's
sign-in off.

- **GitHub**: a GitHub App with Device Flow, expiring tokens, no webhook. Permissions: Contents and
  Workflows, Read and write, Metadata and Actions, Read. The user installs it on the repositories it may
  use. An access token lasts 8 hours, a refresh token 6 months and one use; both work without a secret
  because the token came from the device flow (docs.github.com, Refreshing user access tokens, read
  2026-12-31).
- **Cloudflare**: an OAuth client with authorization code and PKCE, authentication `none`, grants
  `authorization_code` and `refresh_token`, scopes `workers-scripts.admin` ("Workers,
  Admin") and `account-settings.read` (`CLOUDFLARE_SCOPES`). Workers, Edit would not do: it "cannot
  create or delete Workers" (developers.cloudflare.com/workers/authorization/workers/, 2026-12-21). The
  user picks the accounts on Cloudflare's page. The redirect addresses are
  `http://127.0.0.1:<port>/oauth/callback` with the ports 17816, 17817 and 17818, all registered: the
  documentation does not say that another port would do. How long a token lasts is not documented; each
  answer says it.

## 2. What the user sees

In the Publish dialog and in the content manager, `SignIn.svelte` (`packages/ui`) in the token field's
place:

- **Sign in with GitHub** or **Sign in with Cloudflare**, and the link "Use an access token instead",
  which brings today's field.
- GitHub: the code in large letters with Copy, **Open GitHub**, "Waiting for GitHub…" and Cancel. The
  code lasts 15 minutes.
- Cloudflare: the browser opens. "Continue in your browser." with **Open Cloudflare** for a second try,
  and Cancel.
- "Signed in as {name}" and **Sign out**. "Signed in" when the service gave no single name.
- A failure is said, and the button is there again: denied, the code ran out, no connection, the three
  ports taken, the service is busy, or its own words.

**One state decides**: the status last read (nobody, a token, or signed in as whom). The accounts belong to
it and go with it. A token counts only while its field is shown: Sign in leaves the token's way. While a
publish runs, nothing that is found changes where it goes.

**Repository** (`RepositoryChoice.svelte`): a list of those the app is installed on and the user may
write to. Below it **Create a repository**, which opens github.com/new with a name and "private" filled in,
and **Let GladOffice use a repository**, which opens the app's installation page. The list is read again
when the window gets the focus; one that is new in it is chosen. GladOffice creates no repository itself.

**Account**: only when the sign-in reaches several Cloudflare accounts, one choice. The document's own
comes first, and the document keeps the one it was published to (`site.publish.cloudflare.account`).

**The last step at Cloudflare**, once: "Open Cloudflare, choose GitHub and this repository, and press Save
and Deploy." with one link, `https://dash.cloudflare.com/?to=/:account/workers-and-pages/create`. No address
opens the page for one repository. Cloudflare reads the project's name from `wrangler.jsonc`, so a website at
the root of the default branch asks for nothing; what else has to be set (branch, folder, Astro's build
command) is listed below it.

**The web app**: three short steps and the link to GitHub's token page with name, description, owner and
permissions filled in.

## 3. Signing in

`packages/cloud-storage/src/sign-in.ts`, one for the desktop app and the CLI; `fetch` is passed in.

- **GitHub** (`githubCode`, `githubGrant`): `POST github.com/login/device/code`, then
  `POST github.com/login/oauth/access_token` no faster than GitHub says; `slow_down` adds five seconds. A
  lost connection while waiting is no end: the code's time is.
- **Cloudflare** (`cloudflareAsk`, `cloudflareGrant`): `dash.cloudflare.com/oauth2/auth` in the browser,
  the answer at a listener on 127.0.0.1 (`loopback.ts`, Google's sign-in too) that hears one answer with
  the right state and closes, and `POST dash.cloudflare.com/oauth2/token`.
- Then the name: GitHub's login, or the only account's name. A sign-in without a name is kept too.

**Keeping it** (`signInKeeper`): the entry of the pasted token, `github-token` or `cloudflare-token`,
holds either a token or a sign-in (JSON: access token, refresh token, end, name). So one of them is there,
never both. When it is too long for the system's keychain, the access token is left out and renewed.

**Renewing.** A token with less than five minutes left is renewed before it is used, also in the middle
of a long publish or of an open content manager: each request takes the token of now. A refresh token
works once, and at Cloudflare a second use can end the whole sign-in. So renewals wait for each other, and
each reads the store again first:

- all windows of the desktop app share its one main process;
- processes of the CLI share a lock file;
- the app and the CLI do **not** share a sign-in: the app's is in the keychain, the CLI, which has no
  keychain, has its own file. Each has tokens of its own, so neither can end the other's.

A refresh token the service no longer takes removes the sign-in: `signed-out`, "Your sign-in has ended".
A lost connection removes nothing. It stays `signed-out` up to the message, also in the middle of a publish,
with the Worker that was made by then (publish-site.md, 4).

**Sign out** removes the entry first, then tells the service: `POST api.github.com/credentials/revoke`
(GitHub sends its owner a notice by e-mail) or `POST dash.cloudflare.com/oauth2/revoke`. That the service could not be reached is
no failure. The app stays authorised in the user's settings at GitHub and Cloudflare, which they can end there.

## 4. The desktop app

`apps/desktop/electron/sign-in.ts`; all of publish-site.md, 3 holds too, with the native question before
each publish.

- The page never gets a token, a refresh token, a device code or PKCE's verifier: only the code to type
  in, the service's address, the name, and the names of repositories and accounts.
- One sign-in at a time; a new one ends the one before. A page that is loaded anew, Work fully offline and
  closing the window end it, and what was ended is not kept.
- The app closes only once a running renewal is in the keychain, as its refresh token is used up; it waits
  five seconds at most.
- The session's guard (`signInMayReach`, `policy.ts`) opens exactly `POST` to
  `github.com/login/device/code`, `github.com/login/oauth/access_token`, `api.github.com/credentials/revoke`,
  `dash.cloudflare.com/oauth2/token` and `/oauth2/revoke`, and `GET` to `api.github.com/user`,
  `/user/installations`, `/user/installations/<id>/repositories` and `api.cloudflare.com/client/v4/accounts`,
  only while such a request of a sign-in, a renewal or a list runs.
- Without a keychain the sign-in lasts until the app closes, and the dialog says so.

## 5. The command line

`gladoffice login github|cloudflare` prints the address (and GitHub's code) and waits; `gladoffice login`
says who is signed in; `gladoffice logout github|cloudflare` signs out. `publish` and `content` use the
sign-in when `GITHUB_TOKEN` or `CLOUDFLARE_API_TOKEN` is not set; a variable always wins. The sign-in is in
`sign-in.json` in the CLI's settings folder, readable by the user alone (0600), not encrypted, as the help
says. Cloudflare's sign-in needs a browser on the same computer.

The MCP server has neither command: signing in is a person's act.

## 6. Not checked against the services

Written from the documentation, with no request that signs in. Open until a person has signed in: whether
Cloudflare's `account-settings.read` lists the accounts, how long its tokens last, and whether its import
page fills in Astro's build command.

## Tests

`packages/cloud-storage/tests/sign-in.test.ts` (services of our own, no network):

- `GitHub’s code is waited for, no faster than it says`
- `a denied, an expired and a cancelled sign-in at GitHub end with their reason`
- `a lost connection while waiting is not the end`
- `Cloudflare’s code is exchanged with the verifier, and without a secret`
- `a sign-in is kept with its name, a pasted token as it is`
- `a token that is about to end is renewed once, whoever asks`
- `a request in a long publish takes the token of now`
- `a sign-in that has ended is removed, a lost connection removes nothing`
- `a sign-in that ends in a long publish is said as that, with what was placed`
- `a sign-in too long for the keychain is kept without its access token`
- `signing out removes the sign-in, then tells the service`
- `the repositories are those the app may write to, the accounts those the user picked`

`packages/cloud-storage/tests/loopback.test.ts`:

- `the listener hears one answer with the right state, and closes`
- `a port that is taken leaves the next one, and all taken is said`

`apps/desktop/electron/sign-in.test.ts`:

- `the page gets the code and the name, never a token`
- `Cloudflare’s sign-in opens the browser and hears its answer on this computer`
- `a new sign-in ends the one before, and Cancel ends the wait`
- `a sign-in cancelled while its name is asked for is not kept`
- `the app closes once a renewal is kept, and does not wait for ever`
- `Work fully offline signs nobody in`
- `without a keychain the sign-in lasts until the app closes`
- `two windows that publish at once renew the token once`
- `a publish and an open website use the sign-in, after the native question`

`apps/desktop/electron/policy.test.ts`: `a sign-in reaches only its own addresses, while it runs`.

`packages/ui/tests/sign-in.svelte.test.ts`:

- `a build without a client shows the token field alone`
- `the code is shown large with Copy and the way to GitHub, then who is signed in`
- `a failure is said and the button is there again`
- `a repository made meanwhile is chosen when the window gets the focus`

`packages/artboard/src/components/dialogs/PublishSiteDialog.test.ts`:
`a sign-in takes the token’s place, and several accounts are one choice`,
`Sign out takes the accounts along, and a token out of sight is not used`.

`apps/web/tests/components/content-sign-in.test.ts`:

- `a token out of sight is not used once somebody has signed in`
- `a sign-in that ended is made again, and the same website opens`

`packages/cli/tests/login.test.ts`:

- `login github prints the code and keeps the sign-in for the user alone`
- `login cloudflare hears the browser’s answer`
- `an environment variable wins over the sign-in`
- `two commands at once renew the token once`
- `logout removes the sign-in`
- `a build without a client says what to do instead`
