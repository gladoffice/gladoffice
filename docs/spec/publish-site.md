<!-- SPDX-License-Identifier: Apache-2.0 -->

# Publish a website

Beta. A website design goes on the web with one press (decision 2026-12-31), in one of two ways:

- **Cloudflare**, in the desktop app and the CLI: straight to the user's own Cloudflare account. The
  site is the user's own Worker, at `https://<name>.<account>.workers.dev`.
- **GitHub** (7), in the web app too: a commit in the user's own repository, which the user connects
  to Cloudflare once.

GladOffice has no server in this: the user's computer talks to the service. Publishing again sends
only the files that changed. Cloudflare's API answers no request from a web page, so the web app's
dialog says in one sentence that the desktop app can publish there; the mobile app has no Publish.

**Targets.** All share the Export row and the dialog's frame (the export, progress, failure, address), the
files (`siteFiles`) and `PublishError` (`packages/cloud-storage/src/site.ts`) and the document's
`site.publish`. A target's own is its fields, texts and token, a `PublishTarget`
(`packages/artboard/src/publish/target.ts`, listed in `targets.ts`), its core module in
`packages/cloud-storage`, and its entry in `site.publish`. With more than one the dialog shows a
choice above the fields. Parts 1 to 3 and 6 below describe Cloudflare, part 7 GitHub.

The Privacy page (site-pages.md) and the Help guide `publish-website` (help-site.md, Guide pages) tell
the user what is sent, where the token stays and what to do: they change with this spec.

Not in it: other hosts, own domains, a list of the account's sites, deleting a site,
statistics. The user does those in Cloudflare's dashboard.

Size: about 1,300 lines of product code for Cloudflare and 900 for GitHub, without dictionaries and
tests, each with a core, the desktop app, the dialog and a command; the budgets were 600.

## 1. What the user does

File › Export design, for a website: below the formats, the row **Publish…** opens a
dialog of its own. An app or another design has no such row.

- **Sign in with Cloudflare** ([publish-sign-in.md](publish-sign-in.md)), and below it "Use an access
  token instead", which brings the next field.
- **API token**, only while none is kept, with a link to Cloudflare's page for a new token (its
  permissions chosen by the link) and the permissions it needs: Workers Scripts, Edit, and Account
  Settings, Read.
- **Site name**: the first part of the address. Suggested from the document's name; the name it was
  published as, once it was.
- "Anyone on the internet can open the site."
- **Publish**. The app's own system dialog asks once more, each time (3). Then the progress, with
  Cancel.
- The **address**, with Copy and Open. A new address can take a minute to answer, and the dialog
  says so.
- **Forget token**, while one is kept; "The token could not be removed: {error}" when it stays.

A failure is said in the dialog and the fields stay for another try:

| Reason       | What it says                                                                    |
| ------------ | ------------------------------------------------------------------------------- |
| `token`      | Cloudflare did not accept the token (the token field comes back)                |
| `permission` | the token lacks a permission, with both named (the token field comes back)      |
| `accounts`   | the token reaches several accounts: make one for a single account               |
| `no-address` | the account has no workers.dev address yet: open Workers & Pages there once     |
| `taken`      | the account already has a Worker of that name, which this document did not make |
| `too-large`  | a file over 25 MB, by name                                                      |
| `too-many`   | over 20,000 files                                                               |
| `busy`       | Cloudflare is busy or out of order                                              |
| `offline`    | no connection, or Work fully offline is on                                      |
| `refused`    | Cloudflare's own words                                                          |

## 2. What is sent

`publishToCloudflare` (`packages/cloud-storage/src/cloudflare-site.ts`), one for the desktop app and the
CLI; `fetch` is passed in, and it uses nothing of a page or of Node. The files are those of the
Website folder export (editors/website-app.md, Export), unzipped, without its
README.md (notes for developers, with the document's name); there is no second renderer. The
export's paths are relative, so the pages work at the root of the address.

Cloudflare's direct upload of static assets (developers.cloudflare.com, Workers › Static Assets ›
Direct Uploads, read 2026-12-31), all below `https://api.cloudflare.com/client/v4`:

1. `GET /accounts` for the account, unless it is given: the document's own when the token reaches
   it, else the only one; several are refused (`accounts`).
2. `GET …/workers/subdomain`: the account's part of the address. It is never made for the user.
3. `GET …/workers/scripts`, each time: a Worker of that name is written over only if this document
   published it and it carries the tag `gladoffice`; else `taken`. A document may come from someone
   else, so its word alone is not enough.
4. `POST …/workers/scripts/<name>/assets-upload-session` with every path, its size and its key (the
   first 32 hex digits of the SHA-256 of content and media type). Cloudflare answers which keys it
   lacks.
5. `POST …/workers/assets/upload?base64=true` for each group of missing files.
6. `PUT …/workers/scripts/<name>` with the assets alone: no code, no binding, tagged
   `gladoffice`. `404.html` is the page
   not found when the site has one.
7. `POST …/workers/scripts/<name>/subdomain`: the workers.dev address on, preview addresses off.

- A 429 or 5xx is asked again, four times in all, after 1, 2 and 4 seconds. A lost connection is
  not. Cancel stops the request that runs, or the pause. A token with a character no header takes is
  `token` before any request.
- **Limits**, checked before the first request: 20,000 files and 25 MiB a file (a free account's).
  The name is one label of an address: `a–z`, `0–9` and `-` inside, at most 63 characters.
- The token is in the `Authorization` header and nowhere else: not in an address, an error or a log.

## 3. The desktop app

The page exports the folder and hands it to the main process (`apps/desktop/electron/publish.ts`),
which alone talks to Cloudflare. What is protected: the token, and the user's name on the web.

1. **A person agrees to each publish.** The main process asks in a native dialog, before any
   request: the name, that anyone can open the site, and that it takes the place of the one
   published before. Cancel is the default and the Escape answer. A script in the page or an agent
   can open the dialog but not answer it, as with an agent's permission (desktop-electron.md, Held
   commands). One publish at a time.
2. **The page never gets the token.** `publish_status` says only whether there is one, and who is signed
   in. It is kept in
   the system keychain as `cloudflare-token`, once Cloudflare has accepted it; without a keychain,
   in memory until the app closes, and the dialog says so. The page's `keychain_*` commands take the
   AI entry and Google's sign-in (cloud-storage.md, 7) alone. Forget token and Clear all data remove it.
3. **One host.** The requests run in a session of their own, whose guard (`publishMayReach`,
   `policy.ts`) lets out only `api.cloudflare.com`, only the paths of part 2, and only while a
   publish runs. The content of published websites uses the same session, with rules of its own
   ([site-content.md](site-content.md), 7). With Work fully offline on, nothing leaves.

## 4. What the document keeps

`site.publish`: an entry for each target (docs/format/glad.md), never a token; Cloudflare's is
`cloudflare: { account, name, address }`. It is written
once the Worker may exist, so a publish that was cut off still knows its own Worker. It is no edit: no undo step,
and the document is unsaved. A copy of the document publishes to the same site; the native dialog
says that it takes the place of the one before.

A malformed value is dropped on reading. The field is minor 1 of the format: a file with none stays
6.0.

## 5. The command line

`gladoffice publish <file.glad> --cloudflare --name <name> [--account <id>] [--replace]` exports the
folder as `convert --to html` does (with a local browser) and prints the address. The token comes from the
environment, `CLOUDFLARE_API_TOKEN`, else from `gladoffice login cloudflare`
([publish-sign-in.md](publish-sign-in.md), 5): an argument would stay in the shell's history. `--name` may be
left out for a document that was published before. `--replace` writes over a Worker the document did
not publish. The document's `site.publish` is written back into the file, which is read
again for it: an edit saved during the upload stays.

`gladoffice publish <file.glad> --github <owner/repository> [--branch] [--folder]
[--astro | --hugo] [--actions] [--replace]` makes the commit of part 7 with the token of `GITHUB_TOKEN`, else of `gladoffice login github`, and prints the
repository's address and what connects it to Cloudflare. `--replace` takes the place of another
document's website there, never of other files.

The MCP server does not offer it: a public act needs a person (parity guard, `notOffered`).

## 6. Not checked against Cloudflare

Written from its documentation, with no request to the real service: whether listing accounts needs
Account Settings, Read (its reference names no permission), and what the API answers for an account
without a workers.dev address. The endpoints of steps 4 to 7 are those of the current direct-upload
guide, although the API reference marks the script endpoints as older ones. The tag is documented for
step 6 and for the list; if the service dropped it for a Worker of files alone, a second publish would
say `taken`. Static assets do not answer Range requests, which may keep Safari from playing a video.

## 7. A GitHub repository

The website becomes one commit in a repository of the user's; Cloudflare's own build (Workers Builds)
or a GitHub Actions workflow puts each commit on the web. GitHub's API answers web pages, so one
core, `publishToGithub` (`packages/cloud-storage/src/github-site.ts`), serves the web app, the desktop
app and the CLI.

**The dialog.** The repository (`owner/name`, or its address pasted); the token, only while none is
kept, with the link to GitHub's page for a fine-grained token and the permissions; and, folded,
Options: branch (empty: the default one), folder, Publish as (Website files, Astro project or Hugo
project; the form of the last publish), Publish with GitHub
Actions, below which the project name stands while it is on: where the secrets are there already, the
commit itself writes over the Worker of that name. GladOffice makes no repository: a token for one repository needs the repository first. While the field is empty,
**Create a repository** below it opens GitHub's page for a new, empty one with its name filled in.
A website begun under "New website" ([site-content.md](site-content.md), 1) has `site.publish.github` with an
empty `repository` and its project, which Publish as proposes; test: `a new website with a project proposes it, and
the dialog says where a repository is made` (`packages/artboard/src/publish/github.test.ts`).
In the desktop app **Sign in with GitHub** stands in the token's place, and then the repository is chosen from a
list ([publish-sign-in.md](publish-sign-in.md), 2).
After publishing the dialog names what is left to do once: for Cloudflare the button to press, the project name,
branch, root directory and (for a project) build command with a link to its import page, for Actions the project name (the
Worker the workflow writes over) and the two secrets with a link to the repository's page for them.

**The token** needs Contents, Read and write, for that repository, and with the Actions option
Workflows, Read and write. In the web app the page keeps it: in memory, or with Remember in
`localStorage` (`gladoffice.publish.githubToken`, unencrypted as the dialog says; never in a settings
backup). In the desktop app it is `github-token` in the keychain, and everything of part 3 holds: the
native question each time, the token never back in the page, only `api.github.com` and only the paths
below. It is in the `Authorization` header and nowhere else. The web app names three steps and links to
GitHub's token page, which the link fills in.

**In the repository**, at its root or in the chosen folder:

- `public/`: the Website folder export. Or the Astro project's files, whose build goes to `dist/`,
  or the Hugo project's, whose build goes to `public/`.
- `wrangler.jsonc`: the Worker's name and which folder is the site. The name is the repository's and the
  folder's (`site-worker.ts`), the folder written as in the workflow's name below, so that no folder's site takes the
  place of another's: `bakery-a-b` for `a/b`, `bakery-a--b` for `a-b`. One over 63 characters, or whose folder has
  capitals, dots, underscores or a hyphen at its end, is cut and ends in eight digits of a hash.
  The owner and the branch are not in it: two repositories of one name in one Cloudflare account, or two
  branches with the same folder, share a Worker. Another rule would rename the sites that are published, so the
  user changes the name in this file, which GladOffice then leaves alone.
  Cloudflare's build needs it. It is written when there is no Wrangler file, and again only while it
  is as GladOffice wrote it: one the user changed or brought is the user's.
- `.gladoffice.json`: the document's id, the list of the files GladOffice wrote and, in `articles`,
  git's hash of each article as it wrote it last.
- `.pages.yml`, at the root of the repository also for a site in a folder: Pages CMS reads it there
  alone (pagescms.org/docs/configuration, read 2026-12-31). It is the project's
  (editors/website-app.md, Astro project: standard pages), its paths with the site's folder before
  them. It is written when there is none, and again only while it is as GladOffice wrote it: one the
  user changed, removed or brought stays so, also one of another website in the repository, whose
  articles are then the only ones it describes. It goes when the site no longer has a blog.
- With the Actions option `.github/workflows/gladoffice-website.yml` (with the folder's name for a
  folder, its hyphens doubled and its slashes as hyphens: `a/b` is `-a-b`, `a-b` is `-a--b`): builds the project and deploys with the secrets `CLOUDFLARE_API_TOKEN` and
  `CLOUDFLARE_ACCOUNT_ID`, its actions pinned by commit and Wrangler by version. Hugo is its official release at a pinned
  version, checked against the checksum the workflow holds; no action of a third party installs it. GladOffice never sees those secrets.

**Nothing of the user's is written over.**

1. Without a readable list, the place must be empty but for what GitHub puts into a new repository
   (README, LICENSE, `.gitignore`, `.gitattributes`), which stay as they are; else `content`, naming a
   file, and the user picks a folder or another repository.
2. With a list, only files on it are replaced, and removed once the site no longer has them. A new
   file of the site where the user has one, or a file where the site needs a folder, is `content` too.
3. A list of another document is `taken`. `site.publish.github` fills in the fields and gives no right
   to the place: a translated copy has it too. A copy of the file keeps the document's id, so it
   replaces the site.
4. The branch is never forced. If it moved meanwhile, everything is read again, once.

**Articles belong to the repository, the design to GladOffice** (decision 2026-12-31;
`github-articles.ts`). An article is a file below `src/content/posts/` (Hugo:
`content/blog/`); the design's own texts beside
it (`src/content/<page>.json`, `blog.json`) and its pages are written over as before.

1. An article whose hash is neither the new one nor the one in the list was changed there, and one on
   the list that is gone was removed there: both stay so, also when a publish in between had no articles. An article of the user's own is never touched,
   also where the document has a post of that name; a new post is added under its own name
   (`post.slug`, editors/website-app.md, Posts), and one that left the document
   is removed only while it is as GladOffice wrote it. An article put back as it was follows the
   document again.
2. A list without hashes claims no article: each that differs from the new one is the user's.
3. A picture below `public/assets/` (Hugo: `static/assets/`) that was changed there stays while an article uses it, and one the
   site no longer has stays while an article of the repository uses it. One removed there stays away
   when only articles left alone used it. To know this the articles that are not GladOffice's are read,
   only when such a picture exists. The projects name their `assets/` after their content
   (`stableAssets`): numbered names would put another picture into an article left alone. An address on
   another website stays as it is (`an address on another website keeps its picture name, the site’s own
follows`); a text that spells out `assets/1.png` is still changed.
4. When an Astro project becomes a Hugo project, or the other way (the list has the other's
   `package.json` or `hugo.toml`), the articles and pictures on the list
   move to the other's folders in the same commit (`placeIn`), then the rules above hold: a changed
   article stays changed, a removed one removed. Those the user added are copied there and stay where
   they are too. In the same form nothing moves. Their Markdown and front matter are the same in both;
   `articlePath` (`packages/platform/src/github-place.ts`) names an article's file for the exports,
   and for this move. Of two articles that would become one file (`index.md` and `index_.md`) the one on
   the list has the name and the other gets a number (`index_-2.md`). As
   HTML files the site shows no articles of the repository; those that are the user's stay where they are.
5. The dialog and the CLI say how many articles were left alone.

**Requests** (`github-repo.ts`, which knows nothing of a site), all below `https://api.github.com/repos/<owner>/<name>`: the repository, `git/ref`,
`git/commits`, `git/trees` and the list's `git/blobs` to read; then `git/blobs` for each changed file
that is not text (text goes inside the tree, up to 5 MB in all), `git/trees`, `git/commits` and
`PATCH git/refs`. Which files changed is known from git's own hashes, so nothing is downloaded. An
empty repository gets its first commit through `contents`, as the Git data API refuses it.
Where GitHub does not show the new branch at once, it is asked again after 1, 2 and 4 seconds, then the
publish ends as `busy`; the next one goes on from that commit.

- Limits: 100 MB a file (GitHub); Cloudflare then takes 25 MB a file. GitHub allows about 80 new
  objects a minute and 500 an hour: over 60 pictures go one each 0.8 seconds, a pause GitHub asks for
  is waited for up to two minutes, and after a longer one (`busy`) the next Publish goes on where it
  stopped, until the page or app closes.
- Reasons of its own: `repository` (not found, or not the token's), `branch`, `folder`, `protected`,
  `content`, `taken`. GitHub says "not found" for a write a token may not make: that is `permission`.
  A 403 is `permission` too, but for an archived repository and an organization's rules (a token's
  lifetime or kind, SAML, allowed addresses): that is `refused`, with GitHub's own words.

Not checked with a real token: the refusals' exact words for a protected branch, an archived repository, an organization's rules and a workflow without
the Workflows permission, the first commit of an empty repository, and Cloudflare's build of the result.

## Tests

`packages/cloud-storage/tests/cloudflare-site.test.ts` (an API of our own, no network):

- `a site is published with every file at its path and type`
- `publishing again sends only the changed files, to the same address`
- `a file that is gone from the site is gone from the web, and 404.html is used`
- `a Worker this document did not publish is not written over without a word`
- `a document’s word alone does not write over a Worker GladOffice did not make`
- `the export’s notes for developers stay off the web`
- `the account is the one named, the document’s, or the only one`
- `each refusal has its reason, and nothing is made`
- `what cannot be published is refused before any request`
- `a site name is one label of an address`
- `a busy server is asked again a few times, a lost connection is not`
- `Cancel stops the requests`
- `a Worker that may have been made is this document’s after a failure`
- `the exported folder’s zip becomes the site’s files`

`packages/platform/tests/site-worker.test.ts`:

- `a Worker is called by its repository and folder`
- `no two folders of a repository meet in one Worker, and each name is one Cloudflare takes`
- `a name that was cut stays the same, however the repository is written`

`packages/cloud-storage/tests/github-site.test.ts` (a repository of our own, no network):

- `a site becomes one commit, with the settings Cloudflare builds from`
- `publishing again sends only what changed, and nothing without a change`
- `a file that is gone from the site is removed, one of the user stays`
- `a repository with other content is left alone, and a folder in it takes the site`
- `a file of the user is never written over, also beside a published site`
- `another document’s site is replaced only when asked`
- `a wrangler.jsonc the user changed or brought is kept`
- `an Astro project lies at the root, and changing the form leaves nothing behind`
- `an article changed, added or removed in the repository stays so`
- `an article removed in the repository stays away, also after a publish without the blog`
- `an article there that is the document’s own word for word is no obstacle`
- `a list without hashes takes every article that differs as the user’s`
- `a picture an article of the repository uses stays as it is there`
- `the articles go along when the website becomes a Hugo project, and back`
- `a publish in the same form moves nothing, whatever lies in the other form’s folders`
- `an article named index that was removed in the repository stays away in the other form`
- `two articles never become one file in the other form`
- `the workflow builds Hugo from its own release, whose checksum it knows`
- `.pages.yml lies at the root of the repository with the paths of the site’s folder`
- `a .pages.yml the user changed, removed or brought is kept`
- `the GitHub Actions workflow deploys with the repository’s secrets and pinned actions`
- `an empty repository gets its first commit`
- `a new branch GitHub does not show at once is asked for again, a few times`
- `folders whose names differ in a hyphen have workflows and Workers of their own`
- `a branch that moved is read again once, and never forced`
- `a renamed repository is found under its new name`
- `each refusal has its reason, and nothing is changed`
- `what cannot be published is refused before any request`
- `a limit of GitHub is waited for when it is short`
- `Cancel stops the requests, and what was sent is not sent again`
- `many files go slower than GitHub’s limit`

`packages/artboard/src/publish/github.test.ts`:

- `the web app commits a website, and the document keeps its place`
- `the token is remembered only when asked, and forgotten`
- `a failure opens the option it asks for`
- `the dialog says how many articles stayed as they are in the repository`
- `a translated copy does not take the place of the first website`
- `Cancel while the files are prepared sends nothing`
- `the desktop app sends through its main process`

`apps/desktop/electron/publish.test.ts` also has
`a commit to GitHub is agreed to in the same dialog, with a token of its own`,
`packages/cli/tests/publish.test.ts` `publish --github commits the website and says what connects it to
Cloudflare`, `publish --github --hugo commits the project, whose articles gladoffice content edits`, and `e2e/web/publish-github.spec.ts` `the web app publishes a website to a repository`.

`apps/desktop/electron/publish.test.ts`:

- `nothing is sent before the person agrees in the native dialog`
- `the token is kept once it is accepted, and never comes back to the page`
- `without a keychain the token lasts until the app closes`
- `a token Cloudflare refuses is not kept`
- `Work fully offline sends nothing`
- `one publish at a time, and Cancel ends it`
- `a publish that was cut off tells the page which Worker is the document’s`

`apps/desktop/electron/policy.test.ts`: `a publish reaches only Cloudflare's paths for it, while it runs`.
`apps/desktop/electron/gate.test.ts`: `the page's keychain commands take its own two entries alone`.

`packages/artboard/src/components/dialogs/PublishSiteDialog.test.ts`:

- `the desktop app publishes a website, and the document keeps its place`
- `a kept token asks for none, and Forget token brings the field back`
- `a token that could not be removed is said as that`
- `a failure is said and the fields stay`
- `only a website has the row`

`packages/cli/tests/publish.test.ts`:

- `publish puts the design's website folder on the web and prints the address`
- `publishing again needs no name and sends only what changed`
- `the token comes from the environment only`
- `a Worker the document did not publish needs --replace`
- `an edit saved while the site is sent stays in the file`

`e2e/web/publish-site.spec.ts` (the dialog in a browser, the main process played by the test):
`a website is published from the Export dialog`.
