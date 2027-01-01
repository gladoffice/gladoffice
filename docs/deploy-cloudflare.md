<!-- SPDX-License-Identifier: Apache-2.0 -->

# Deploying to Cloudflare (owner runbook)

The owner's steps to put GladOffice online, in order. The hosting design and its reasons are in
[`spec/architecture.md`](spec/architecture.md), Build and hosting. Every step here is done by
the owner in the Cloudflare dashboard, at the domain registrar or in GitHub. No agent deploys
or calls Cloudflare (AGENTS.md: never deploy).

Owner decision, 2026-11-12: GladOffice gets a Cloudflare account of its own, separate from the
owner's existing account with its other projects and domains.

## 1. A new Cloudflare account for GladOffice

1. Sign up for a new Cloudflare account with an address meant for the project.
2. Turn on two-factor authentication.
3. In the account settings, turn off every optional analytics and tracking feature you can find
   (Web Analytics, Browser Insights and similar). They stay off for every zone and project
   below. In the gladoffice.com zone also keep Email Address Obfuscation and Rocket Loader
   off (both rewrite the bytes of pages, which the release's file manifest check would
   report: [RELEASE.md](RELEASE.md), The web build's manifest and provenance).
4. Subscribe the new account to **Workers Paid** ($5 a month for each account). The $5 covers
   all four Workers of gladoffice.com (the app, the style site, the Help site, the developer
   docs), each a
   static-assets Worker of up to 100,000 files a version; requests to static assets are free.

## 2. Move gladoffice.com to the new account

Before you remove anything, write down what the old account holds for gladoffice.com: DNS
records, Email Routing rules, Pages projects, redirects and rules. Nothing is deployed yet, so
a short DNS gap does no harm.

1. In the new account, choose Add a domain, enter `gladoffice.com` and take the Free plan. Note
   the two nameservers it gives.
2. Where the domain is registered:
   - **At another registrar:** replace the nameservers with the new pair.
   - **At Cloudflare Registrar:** a domain registered with Cloudflare moves between accounts
     by Cloudflare's own procedure. Check Cloudflare's current documentation, "Move a domain
     between accounts", before you start.
3. Wait until the new account shows the zone as Active.
4. Remove the zone from the old account.
5. Re-create in the new account anything from your list that is still needed.

## 3. Email Routing

1. In the gladoffice.com zone, turn on Email Routing and add your own address as a
   destination.
2. Create the rule `contact@gladoffice.com` → your address.
3. Send a test mail.
4. `README.md` names `contact@gladoffice.com` for questions: check the test mail arrives
   before the first release. Security reports go through GitHub's private report form
   (`SECURITY.md`; owner decision, 2026-12-11).

## 4. GitHub repository and first push

The repository `gladoffice/gladoffice` exists and has been public since its first push
(2026-12-19). The desktop release assets and the secrets below need it.

- Create a Cloudflare API token for deploys, scoped to the new account only: Workers Scripts
  Edit, Pages Edit, Account Settings Read, and for the zone `gladoffice.com` Workers Routes
  Edit (the four Workers attach to path routes). CI deploys with it: it goes into the
  GitHub Environment `production`, never into the repository's secrets (the next section).
- Create the GitHub Environment `desktop-release` (the owner the only required reviewer) and
  set its secrets `DESKTOP_UPDATE_KEY`, `DESKTOP_UPDATE_KEY_PASSWORD` (the updater's minisign
  key, which signs the `.minisig` assets the Electron app checks and `SHA256SUMS`) and
  `APT_GPG_PRIVATE_KEY` (docs/spec/desktop.md, Owner steps for updates;
  docs/spec/desktop-electron.md, Updates). Back up
  `../keep/desktop-updates/keys/` offline first.

### The `production` environment (deploy from GitHub Actions)

Owner decision, 2026-11-28: the release workflow deploys to Cloudflare itself, after you
approve it ([RELEASE.md](RELEASE.md), step 6). Set this up once, in the repository's settings
on GitHub (after the first push, with the Cloudflare account of step 1), before the first tag:

1. **Settings › Environments › New environment**, named exactly `production`. The workflow's
   `deploy` job is the only job that uses it.
2. **Required reviewers**: yourself. Leave "Prevent self-review" off while you are the only
   maintainer (you push the tag and you approve the deploy). Each deploy then waits until you
   press Review deployments › Approve, and nobody else's push can deploy.
3. **Deployment branches and tags**: Selected branches and tags, with one tag rule `v*`.
   The job's ref is the release tag, so a branch can never deploy. The workflow itself also
   refuses a tag whose commit is not in `main` (job `on-main`), which a tag rule cannot
   check. Better still, protect the tags (Settings › Rules › Rulesets, target tags `v*`,
   restrict creations to yourself).
4. **Environment secrets** (on the environment, not Repository secrets; only a job that names
   `production` can read them):
   - `CLOUDFLARE_API_TOKEN`: the token above. Give it the least it needs: Account ›
     Workers Scripts › Edit, Account › Cloudflare Pages › Edit, Account › Account Settings ›
     Read, Zone › Workers Routes › Edit; account resources: the GladOffice account only; zone
     resources: `gladoffice.com` only. No User or Membership permission (the account is named
     by the next secret), no Workers KV, R2, DNS or other. Give it an expiry and replace it
     when it lapses. If wrangler reports a missing permission on the first run, its error
     names it; add only that one.
   - `CLOUDFLARE_ACCOUNT_ID`: the account's ID (Workers & Pages overview, right-hand side).
5. **The ten Pages projects exist** (step 6, 1), named after their subdomain with the prefix
   `gladoffice-`: `gladoffice-font0`, `gladoffice-font1`, `gladoffice-img0`,
   `gladoffice-img1`, `gladoffice-img2`, `gladoffice-img3`, `gladoffice-tmpl0`,
   `gladoffice-thumb0`, `gladoffice-preview0` and `gladoffice-usercontent`, each Direct Upload
   with `main` as its production branch, and with its custom domain. The workflow uploads to
   them and creates nothing.

What the job does and refuses is in [RELEASE.md](RELEASE.md), The web build's manifest and
provenance. It runs wrangler 4.169.0, pinned in the workflow and in the root deploy scripts
(wrangler is not a dependency of the repository; its own dependencies are not locked, so
raise the version deliberately, in the workflow, the scripts and
`tools/tests/release-web-workflow.test.mjs` together).

## 5. The deploy build

A release is deployed from the build GitHub made: `release-web.yml` runs the command below, on
the tag, with the same addresses, attests the result, attaches its file manifest to the
GitHub Release and, once you approve it, deploys that build (steps 6 and 8 below are what its
`deploy` job does, in this order; [RELEASE.md](RELEASE.md), step 6 and The web build's
manifest and provenance). Do not build the release yourself, as a local build is not the
attested one and the live sites would not match the manifest. A local build is for a
rehearsal or a deploy of a commit without a version tag. The addresses in the workflow are
these (`tools/tests/release-web-workflow.test.mjs` compares them).

Build on a machine that has the template pictures and fonts (`bun run assets:fetch` after a
clone), from a clean checkout of `main`:

```bash
GLADOFFICE_SITE_URL=https://gladoffice.com/ \
GLADOFFICE_USERCONTENT_URL=https://usercontent.gladoffice.com/ \
GLADOFFICE_TEMPLATES_URL=https://tmpl0.gladoffice.com/ \
GLADOFFICE_IMAGES_URL=https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/,https://img3.gladoffice.com/ \
GLADOFFICE_FONTS_URL=https://font0.gladoffice.com/,https://font1.gladoffice.com/ \
GLADOFFICE_STYLES_THUMBS_URL=https://thumb0.gladoffice.com/ \
GLADOFFICE_STYLES_PREVIEWS_URL=https://preview0.gladoffice.com/ \
  bun run build:site
node tools/check-web-build.mjs
```

Alpha has no media bucket (owner decision, 2026-11-12): without `GLADOFFICE_MUSIC_URL` the music
library goes to `dist-tmpl/music/` on the template site.

`build:site` runs `build:web`, `build:styles-site`, `build:help-site` and `build:docs-site`,
then writes the sitemap index `dist/sitemap.xml` listing all four sites' sitemaps. It writes
one folder per site:

| Folder                 | Site                                                          | Kind                                                              |
| ---------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| `dist/`                | gladoffice.com, every path the three below leave (the app)    | static-assets Worker `gladoffice` (`wrangler.toml`)               |
| `dist-styles/`         | gladoffice.com/styles and /&lt;lang&gt;/styles                | static-assets Worker `gladoffice-styles` (`wrangler.styles.toml`) |
| `dist-help/`           | gladoffice.com/help and /&lt;lang&gt;/help                    | static-assets Worker `gladoffice-help` (`wrangler.help.toml`)     |
| `dist-docs/`           | gladoffice.com/docs and /&lt;lang&gt;/docs                    | static-assets Worker `gladoffice-docs` (`wrangler.docs.toml`)     |
| `dist-tmpl/`           | tmpl0.gladoffice.com                                          | Pages                                                             |
| `dist-img/`            | img0.gladoffice.com                                           | Pages                                                             |
| `dist-img1/`           | img1.gladoffice.com                                           | Pages                                                             |
| `dist-img2/`           | img2.gladoffice.com (new pictures since 2026-11-19)           | Pages                                                             |
| `dist-img3/`           | img3.gladoffice.com (the desktop app's offline thumbnails)    | Pages                                                             |
| `dist-font/`           | font0.gladoffice.com                                          | Pages                                                             |
| `dist-font1/`          | font1.gladoffice.com (new font families since 2026-11-19)     | Pages                                                             |
| `dist-styles-thumb/`   | thumb0.gladoffice.com                                         | Pages                                                             |
| `dist-styles-preview/` | preview0.gladoffice.com                                       | Pages                                                             |
| `dist-usercontent/`    | usercontent.gladoffice.com (frames that show outside content) | Pages                                                             |

`check-web-build` must pass. It warns at 90 % of a site's file limit (open the next site
then) and fails a Pages folder over 20,000 files, and each Worker's
folder over 99,000 on its own (a Worker version holds at most 100,000 files; on 2026-11-13
`dist/` held 72,408 and `dist-styles/` 48,766, too many for one Worker together; on
2026-12-01 `dist-help/` held 6,498 and `dist-docs/` 38). It also fails a file in one Worker's folder at an address another Worker's
route answers.

## 6. The asset sites (Pages, free)

Deploy them in this order, because each site the main site points at must exist first:
`font0` → `font1` → `img0` → `img1` → `img2` → `img3` → `tmpl0` → `thumb0` → `preview0` →
`usercontent`.

New pictures are named `img2-…` (`NEW_PICTURE_SITE`), so a template that uses one points at
`img2.gladoffice.com`.

**`img3`** (decision 2027-01-01) holds only thumbnails, `thumb/<name>`, which the desktop app's
offline mode takes (docs/spec/desktop.md, Offline mode); no web page asks for one. To open it,
in this order, so that nothing is missing in between:

1. Upload the pack `img-20270101offline-01.tar` to the assets repository before the commit that
   pins it is pushed: a build stops at a pinned pack that it cannot fetch. The pack was made for
   the templates pack of 2027-01-01, whose pin must be joined before this one or with it: with
   the templates before it, six pictures have no thumbnail and 421 thumbnails are not used.
2. Create the project and its domain (1 and 3 below) before the first tag whose
   `release-web.yml` names it. Without the project the deploy stops at `img3`, before the
   template site and the main site change; create it and run the failed job again. Until the
   first upload the address answers 404 or an error, and nothing asks for it.
3. The release deploys `dist-img3/` with the other sites. By hand, from the build of step 5:
   `bun run wrangler pages deploy dist-img3 --project-name gladoffice-img3 --branch main`.
4. Publish the desktop app last: its list of offline files names img3, and Essentials reports
   each of them as failed while the site does not serve it.

To take it back, remove `img3` from the lists (`GLADOFFICE_IMAGES_URL`, the workflow's sites and
live check, `OWN_SITES`, `SITES`, the mobile CSP and the runbooks); the next desktop app then
works as before, with those pictures missing offline until their first use. Unpin the thumbnails
too, or leave them: a build that does not list the site does not write them. Keep the project
online while anyone uses a desktop version that lists it. Running an older tag's deploy again
does not touch it.

Always upload the `dist-tmpl/` of the build in step 5, from the commit you deploy; never an
older `dist-tmpl/` left on the machine. A stale one carries template text that the sources
have since fixed (the release audit of 2026-11-17 found internal names in a build of
2026-11-06). If `tmpl0` was ever uploaded from an older build, upload it again.

1. Create a Pages project with Direct Upload, named `gladoffice-` and the subdomain (for
   example `gladoffice-font0`; the ten names are in step 4), with `main` as its production
   branch.
2. Upload its folder from the table. The `_headers` file inside sets the caching and CORS
   headers.
3. Add the custom domain (for example `font0.gladoffice.com`).
4. Open one file in the browser and check the response headers for
   `Access-Control-Allow-Origin` and `Cross-Origin-Resource-Policy`, and that there is no
   `NEL` or `Report-To` (`curl -sI https://font0.gladoffice.com/dict/af-za-3-0.bdic`).

No site may send `NEL` or `Report-To` (decision 2026-12-21): with them, browsers send error
reports to `a.nel.cloudflare.com` and `b.nel.cloudflare.com`, a third-party request
(docs/spec/architecture.md, Build and hosting). Network Error Logging is off for the zone
(its `nel` setting, since 2026-12-21), so the Workers on gladoffice.com send
neither header. Pages adds them anyway, after the site's own `_headers`: the detach there (`! NEL`,
`! Report-To`; `apps/web/config/static-headers.ts`) did not remove them (measured
2026-12-23, on the custom domains and on pages.dev). What removes them is a **Response Header
Transform Rule** on the zone gladoffice.com, named `Remove NEL`: all incoming requests, remove
`NEL` and remove `Report-To` (since 2026-12-23; it took a minute or two to reach every site).
Keep that rule; a new zone needs its own. The `pages.dev` addresses still send both, and
nothing of ours uses them. The release's "The live sites match the manifest" step
(`tools/release-manifest.mjs --check`) fails while any site still sends either header, one
`ERROR REPORTS` line per site.

`usercontent.gladoffice.com` (docs/spec/architecture.md, Outside content) holds only the
pages of `dist-usercontent/` (`show.<hash>.html` and the others) and its `_headers`; never
upload anything else there, and never put these pages on gladoffice.com. Check one page's
headers: `Content-Security-Policy` ends with `frame-ancestors https://gladoffice.com; sandbox
allow-scripts …`, and `Cross-Origin-Resource-Policy: cross-origin`. Follow the redirect
(`curl -sIL`): Pages sends `/show.<hash>.html` to `/show.<hash>`, and only the last answer's
headers count. The live check (`tools/release-manifest.mjs --check`) compares them for every
page. The pages are
content-named and cached for a year: upload the folder of the build you deploy before (or
with) `dist/`, and keep the old pages there, so a window open on the previous release keeps
working. A Pages upload replaces the site's files, so the release workflow keeps them for you:
before the upload it fetches the files that the previous release's manifest lists for
`dist-usercontent/` and the new build does not write from the live site, checks each against
that manifest's hashes and adds them to the folder (RELEASE.md, The web build's manifest and
provenance). A page needs its own `_headers` rule (its CSP, which lets the app frame it and
its scripts run; without one it gets the site-wide `default-src 'none'; frame-ancestors
'none'`), so the build also writes each page's rule lines to `page-headers.<hash>.json`, and
the carry-over appends the rules of the pages it keeps to the new `_headers` (each for the
address with `.html` and for the one without, where Pages redirects it), from the previous
release's list, which it carries like a page (checked against that manifest's hash). Named by
its content, that list stays on the site beside the new one, so a deploy that stopped after
this upload can be run again. One release back
only: a page two releases old is gone.

The app's Worker (step 8) replaces its files the same way, so the workflow also puts the hashed
files (`dist/assets/`) of the last ten releases into `dist/`. **A deploy by hand must do the
same**, or every open window of an earlier release loses its save and recovery code: run
`GH_REPO=gladoffice/gladoffice bash tools/ci/keep-earlier-releases.sh <tag being deployed>` in the folder that
holds the built `dist*` folders, after the build check and before the first upload (RELEASE.md,
Files of earlier releases).

## 7. Large media (not in Alpha)

No R2 bucket for Alpha. When Beta brings large videos and 3D models, the owner decides
between R2 (custom domain, CORS, `Cross-Origin-Resource-Policy: cross-origin`; music-library.md,
Served files, The bucket) and another host such as release assets of a separate GitHub
repository (TODO, Beta). With R2, reads are not free: beyond 10 million a month each costs
$0.36 a million (Class B), and storage beyond 10 GB $0.015 a GB-month; add a **Cache
Everything** cache rule on the bucket's custom domain so most reads come from Cloudflare's
cache, never from the bucket (docs/spec/architecture.md, Build and hosting, Large media).

## 8. gladoffice.com (four static-assets Workers)

The domain is served by four Workers with static assets only (no Worker script), each on
path routes of `gladoffice.com`. Cloudflare picks the most specific route, so the app's
`gladoffice.com/*` takes only what the style, Help and docs routes leave (`/styles`, `/help`,
`/docs`, each in English and with a language code first, `/de/help/…`), its converter files
under `/convert/` among them. The routes are in the wrangler files at the repository root; you
do not add them by hand.

1. In the gladoffice.com zone, add the DNS record a route needs: `AAAA`, name `@`
   (gladoffice.com), content `100::`, **Proxied**. No server stands behind it; the Workers
   answer every request. Do not add `gladoffice.com` as a Worker custom domain: the routes
   do the work.
2. From the repository root, with the API token from step 4 in `CLOUDFLARE_API_TOKEN`, run
   `bun run deploy`. It first runs the release gate (`node tools/ci/release-gate.mjs`,
   [RELEASE.md](RELEASE.md)), which stops the deploy unless a recorded green release suite
   covers the commit, then `tools/check-deploy.mjs` on all four folders, which
   refuses a `dist/` without its build record, a sparse build or one that fails
   `check-web-build`; a `dist-styles/`, `dist-help/` or `dist-docs/` that is missing, a
   `dist-styles/` or `dist-help/` built for local review (`--local-assets`), and a
   `dist-styles/` that still holds its thumbnails or previews; any folder not built from
   the commit checked out on a clean tree (its `gladoffice-build.json` records both: commit
   or remove every change, then build again), so a local build deploys only folders of the
   commit the release gate approved; and any folder over 99,000 files or with a file at
   another Worker's address. Ignored build inputs (installed dependencies, packs, generated
   WASM) are outside that record: fetch and build them for this commit first. Then it deploys `wrangler.styles.toml`,
   `wrangler.help.toml`, `wrangler.docs.toml` and `wrangler.toml`, in that order. To deploy
   one Worker after a change to only its site, run `bun run deploy:styles`,
   `bun run deploy:help`, `bun run deploy:docs` or `bun run deploy:app`; each checks its own
   folder first (`deploy:app` after the release gate).
3. wrangler prints a warning for each route: "The following routes will attempt to serve
   Assets on a configured path". That is expected: a route keeps its path, and each folder
   holds its files at those paths (`dist-styles/de/styles/…`, `dist-help/de/help/apps/…`).
4. In the dashboard, under Workers & Pages, check that each of the four Workers lists its
   routes (`gladoffice`: `gladoffice.com/*`; `gladoffice-styles`, `gladoffice-help` and
   `gladoffice-docs`: 43 each, the section's sitemaps and the section in English and under
   each of the 20 other language codes).
5. When the earlier Knowledge Worker (`gladoffice-knowledge`, at `/knowledge`, `/apps`,
   `/formats`, `/conversions` and their language paths) was ever deployed, delete it and its
   routes (Workers & Pages › gladoffice-knowledge › Settings › Delete), so those paths fall
   back to the app (owner decision, 2026-12-01: the section is Help, at /help).
6. `www.gladoffice.com`, if you want it: a proxied DNS record for `www` and a Redirect Rule
   to the bare domain.
7. Check what was deployed against the release's manifest: `node tools/release-manifest.mjs
--check https://gladoffice.com/ --manifest gladoffice-web-manifest.txt`, and each asset
   site by its own address (RELEASE.md, step 8).

## 9. Desktop updates (apt repository)

1. Create a Pages project `gladoffice-apt` with the custom domain `apt.gladoffice.com`.
2. After each desktop release, upload the release workflow's `gladoffice-apt-repository`
   artifact (docs/spec/desktop.md).

The Flatpak's repository, once it is released, goes the same way: a Pages project
`gladoffice-flatpak` with the custom domain `flatpak.gladoffice.com`
([RELEASE.md](RELEASE.md), Flatpak).

## 10. After launch

- Open https://gladoffice.com/, a new document in each editor, /styles, /zh/styles/, /help,
  /help/apps/pdf, /de/help/formats/docx, /help/conversions/docx-to-pdf, /docs and /docs/cli.
  Each page should load with no console errors and make no requests to third parties. A
  missing page under /styles/ shows the style site's 404 page, under /help the Help site's,
  under /docs the docs'; one elsewhere the app's.
- Open a `.doc` online, so that the converter chunks load. Run
  `curl -I https://gladoffice.com/<a converter chunk>` and check the headers: they must be the
  app's (`Cross-Origin-Embedder-Policy: require-corp`), which shows that the `/convert/…`
  routes reached the app's Worker.
- Check the style thumbnails on the real template site.
- In each Worker's metrics, invocations should stay near zero, because static assets are
  free and unlimited, on path routes too. If the billing page shows invocations charged for
  the routes, tell the coordinator (architecture.md, Build and hosting, Later).
