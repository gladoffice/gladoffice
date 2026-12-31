<!-- SPDX-License-Identifier: Apache-2.0 -->

# Releasing GladOffice (owner runbook)

From the release commit to the published release, in order (owner decisions, 2026-11-22).
The release suites are started by hand, early. The tag, the release and the deploy only
look up their recorded result and rerun nothing. The details of each tier are in
[testing/ci.md](testing/ci.md); the Cloudflare steps are in
[deploy-cloudflare.md](deploy-cloudflare.md); the version numbers are in
[spec/architecture.md](spec/architecture.md) › Releases and version numbers.

## Versions and the suite each one needs

| Release                                               | Tag                                        | Suite                   |
| ----------------------------------------------------- | ------------------------------------------ | ----------------------- |
| Alpha (owner decision, 2026-12-18)                    | `v1.0.0-alpha.N`                           | full or lite            |
| Beta                                                  | `v1.0.0-beta.N`                            | Release suite (full)    |
| 1.0.0 Stable, every later minor or major              | `v1.0.0`, `v1.1.0`, `v2.0.0`, any `vX.Y.0` | Release suite (full)    |
| a patch                                               | `vX.Y.Z` with Z > 0                        | full or lite            |
| a tester build (any other pre-release)                | `v1.0.0-rc.1`, `v1.0.0-alpha.1.test.2`     | full or lite            |
| a deploy of a commit without a version tag            | none                                       | Release suite (full)    |
| only site files changed since the full or lite record | as above                                   | that record, plus sites |

Release names are Alpha, Beta and 1.0.0; never "v1" or "v2" in prose. A tester build sorts
after the release it follows and before the next one (`1.0.0-alpha.1` <
`1.0.0-alpha.1.test.2` < `1.0.0-alpha.2`), as the desktop updater compares.

The pre-alpha and its builds (owner decision, 2026-12-18): the first public deploy, on
2026-12-18, is a pre-alpha tagged `v1.0.0-alpha.0`, released as the `v1.0.0-alpha.N` row
above. The builds after it are tagged `v1.0.0-alpha.0.dev.N` (N = 1, 2, …): tester builds,
so the release gate takes a full or lite record for them. The formal Alpha release is
`v1.0.0-alpha.1`. Semantic-version order, which the updater and apt follow:
`1.0.0-alpha.0` < `1.0.0-alpha.0.dev.1` < `1.0.0-alpha.0.dev.2` < … < `1.0.0-alpha.1`.
None of them can be a Microsoft Store package: the Store's four-part version
(`apps/desktop/scripts/msix.mjs`) takes only `-alpha|beta|rc.N` with N from 1, so
a Windows release of `alpha.0` or an `alpha.0.dev.N` has the installer and no Store package.

## The runbook

1. **Choose the release commit** on `next`, fast-forwarded into `main`: every batch for the
   release merged, `bun run test:affected` clean, and the local all-browser E2E run done
   (AGENTS.md › Commands). Then, on that commit in a clean tree, run
   `bun run release:tag 1.0.0-alpha.1` (`tools/ci/version.mjs`): it writes the version into
   every file that holds it (`bun run version:set 1.0.0-alpha.1` does only that), runs the
   release check, commits "Version 1.0.0-alpha.1" and makes the annotated tag
   `v1.0.0-alpha.1`, locally only. It refuses a version that is not newer, and prints the two
   push commands: the branch now (step 2), the tag after the green suite (step 5). The version
   commit is a product change, so it comes before the suites, never after them.
2. **Push** `main`. The push tier (`ci.yml`, `web.yml`) runs on it by itself, about 25 min.
3. **Trigger the release suite early**, such as the evening before, so it runs overnight:
   Actions › Release suite (full) › Run workflow on `main`, or
   `gh workflow run full.yml --ref main`. Full for a formal release (Beta, 1.0.0, every
   minor or major), about 3-5 h; `release-lite.yml` for an Alpha, a patch or a tester build,
   about 2 h (an Alpha takes either; owner decision, 2026-12-18; `docs/testing/ci.md` ›
   Release suite times). macOS never holds up a release (decision 2026-12-22): the suite
   starts Release suite (macOS) as a run of its own, which nothing waits for; write the
   failures its issue lists into `TODO.md`. After site-only edits (Help text, style pages) trigger
   `release-sites.yml` instead, about 30-60 min. A failed run opens the issue "Release
   suite (<level>) failing"; fix, push and trigger again.
   Before a desktop release also trigger the Desktop suite on the commit you will tag, with
   the systems you will release, such as
   `gh workflow run desktop-suite.yml --ref main -f systems=linux` (the default is
   `linux,windows`; `macos` is always a run of its own; about 1-2 h). It is apart from the release suites: a desktop
   failure holds up only the desktop release, never the web one.
4. **The green run is the record.** After it, a change that touches no product file keeps
   it valid (below); anything else needs a new run of the suite.
   Meanwhile, at most a week before the tag, run
   `gh workflow run release-web.yml --ref main`: started by hand on `main` it builds the
   sites and deploys nothing, and it leaves the style site's renders (about 0.4 GB) in
   `main`'s cache. A tag's build can read that cache but never another tag's, and without it
   renders all 20,376 again, about 100 minutes. GitHub drops an entry unused for seven days,
   or sooner when the repository's caches pass 10 GB; `gh cache list --key styles-renders-`
   shows whether it is there.
5. **Push the tag** that step 1 made (`git push origin v1.0.0-alpha.1`). The tag
   starts `release-web.yml` only: the order (decisions 2026-12-23 and 2026-12-27) is web first, then Linux and
   the unsigned Windows installer, then the unsigned macOS app, so a desktop release is a separate run started by
   hand on a tag (step 7). Its first job is the release gate: it
   looks the record up and fails, saying what to trigger, when none covers the commit.
   Nothing reruns. Check it yourself first with the command
   `node tools/ci/release-gate.mjs v1.0.0-alpha.1`.
6. **Web build and deploy**: `release-web.yml` (started by the tag) builds every deployed
   folder on GitHub's runners, attests the build and, once you approve it, deploys that same
   build to Cloudflare, then attaches the file manifest and the third-party notices to the
   release and, after a second approval (the Environment `npm`), publishes the CLI's
   platform packages (macOS's only if they are ready then) and then the `gladoffice` npm package that the same run packed
   ([The web build's manifest and provenance](#the-web-builds-manifest-and-provenance) and
   [The npm package](#the-npm-package), below). Watch the run in Actions. When `build` and `provenance` are green, `deploy` waits
   for you: open it, check that the tag and commit are the release you meant, and press
   Review deployments › Approve (the Environment `production`, set up once in
   [deploy-cloudflare.md](deploy-cloudflare.md), step 4). The job then verifies the
   attestation and every file, uploads the nine asset sites and the four Workers in the
   order of that file's steps 6 and 8, and checks the live sites against the manifest; a red
   job means the release is not (fully) online: read the log, fix, and run the failed job
   again (a deploy of the same files is harmless to repeat; approve it again). To deploy by
   hand instead (the job cannot run, or an emergency), take **that** build, never a local one:

   ```bash
   tag=v1.0.0-alpha.1
   gh run download <run id> -R gladoffice/gladoffice -n gladoffice-web   # the tarball and the manifest (they may land in a folder named gladoffice-web)
   git clone https://github.com/gladoffice/gladoffice release && cd release && git checkout "$tag"
   # both built by release-web.yml from this tag and this commit, as the deploy job checks:
   # an artifact of another run or release fails here
   verify() { gh attestation verify "$1" -R gladoffice/gladoffice \
     --signer-workflow gladoffice/gladoffice/.github/workflows/release-web.yml \
     --source-ref "refs/tags/$tag" --source-digest "$(git rev-parse HEAD)"; }
   verify ../gladoffice-web.tar.gz && verify ../gladoffice-web-manifest.txt
   tar -xzf ../gladoffice-web.tar.gz                                     # the deployed folders, at the root
   bun install --frozen-lockfile --ignore-scripts                        # the deploy checks need the sources, not a build
   node tools/release-manifest.mjs --check . --manifest ../gladoffice-web-manifest.txt
   node tools/packs/packs.mjs fetch --only fonts                          # the pinned hosted fonts, which the build check compares with the font sites
   node tools/ci/release-gate.mjs && node tools/check-deploy.mjs          # every guard of `bun run deploy`, before anything is uploaded
   ```

   Only when both pass, upload the asset sites and run `bun run deploy` from that checkout
   ([deploy-cloudflare.md](deploy-cloudflare.md), steps 6 and 8; no build step). The deploy
   commands run the release gate and the deploy guard again, with the commit's tag, and stop
   when either fails; run first, they can no longer stop the Workers' upload after the asset
   sites already took the new release. Stop at the first command that fails. The folders are
   bound to the tag by the two attestations, each tied to the tag and its commit, and the
   manifest check; a local build is never deployed this way. `check-deploy` also matches the
   commit each folder's `gladoffice-build.json` records (the tag's, built on a clean tree) to
   HEAD, the tag's commit in this checkout (docs/spec/architecture.md, Build and hosting).

7. **Desktop release**, by hand, when the web release is live, on its tag (or a later one):

   ```bash
   gh workflow run desktop-release.yml -R gladoffice/gladoffice --ref v1.0.0-alpha.1 -f systems=linux
   ```

   (`systems`: `linux`, the default; `windows`, the unsigned installer; `linux,windows` for
   both; `macos`, the unsigned Apple silicon `.dmg`, always a run of its own; each system once
   per tag, a fix is a new tag). Approve or reject a macOS run soon: one publishing run waits at
   a time, whatever its system. The run passes the release gate (which here also needs a green Desktop suite
   run on the tag's commit that built those systems, step 3), builds the chosen systems'
   packages once and smoke-tests them; its `updates` job then waits for your approval (the
   Environment `desktop-release`, [spec/desktop.md](spec/desktop.md), Owner steps for
   updates): check the tag and the systems, and approve. It attests the packages (GitHub
   build provenance), attaches them to the tag's release, adds the AppImage's, the
   installer's and the `.dmg`'s `.minisig`, electron-updater's feeds (`latest-linux.yml`, `latest.yml`),
   `SHA256SUMS` over the release's desktop assets with its `SHA256SUMS.minisig` (signed with
   the updater key), marks the release **latest** once its feeds are up (a web release
   never is; nor a release missing a system GitHub's latest carries) and, with Linux, builds the apt repository; upload that to `apt.gladoffice.com`
   ([deploy-cloudflare.md](deploy-cloudflare.md), step 9). After a system's first desktop
   release (or to point the Install dialog at a newer one) set its tag in
   `apps/web/src/desktop-releases.json` and commit it: the next web deploy's Install dialog
   offers that system ([spec/shell.md](spec/shell.md), Install). macOS only once the dialog has
   its note on Open Anyway (TODO.md, "The macOS app's words"). With the first one, the desktop
   guide goes live ([spec/help-site.md](spec/help-site.md), Guide pages). **Before the app packages are
   published**, with the web release deployed: `node tools/check-app-models.mjs <the app
build's dist>` must say every model piece is on gladoffice.com (the apps download Colorize's
   and Smart Denoise's models from `models/<sha>/`; [spec/desktop.md](spec/desktop.md), What
   the app carries). A web deploy whose model changed drops the old `models/<sha>/`: copy the
   old folder into the deploy while an app release that names it is supported.
   **Once, before the first public release** (and again only when `tools/aac-wasm/build.mjs`
   pins another archive): publish the AAC encoder's source, which NOTICE.md offers (the
   Fraunhofer licence asks it of every binary we hand out; tools/aac-wasm/README.md). The
   archive is the one the build fetched, checked against its SHA-512:

   ```bash
   gh release create source-fdk-aac-free-2.0.3 -R gladoffice/gladoffice --latest=false --title "Source: fdk-aac-free 2.0.3" \
     --notes "Unmodified source of the AAC encoder GladOffice ships (NOTICE.md, tools/aac-wasm)." \
     ../keep/push-day/fdk-aac-free-2.0.3.tar.gz
   ```

8. **After the release**: check the live sites against the release's manifest (below), the
   deploy smoke test (`node tools/smoke-deploy.mjs`,
   [spec/quality.md](spec/quality.md) › Release process), the after-launch checks
   ([deploy-cloudflare.md](deploy-cloudflare.md), step 10), then close the issues the
   release fixed and any "Release suite … failing" issue left open. Check the desktop
   downloads as a user would ([spec/desktop.md](spec/desktop.md), Verifying a download):

   ```bash
   gh release download <tag> -R gladoffice/gladoffice --dir check && cd check
   minisign -Vm SHA256SUMS -P "$(node ../apps/desktop/scripts/release-assets.mjs --app-key)"  # signed with the updater key
   sha256sum -c SHA256SUMS                                                                       # every asset it lists
   gh attestation verify GladOffice-linux-amd64.deb -R gladoffice/gladoffice \
     --signer-workflow gladoffice/gladoffice/.github/workflows/desktop-release.yml \
     --source-ref refs/tags/<tag>                                                              # built by desktop-release.yml from the tag
   ```

### Homebrew

After each desktop release with Linux, once `gladoffice/homebrew-tap` exists (GladTerm's release
creates it; until then skip this). From this repository's checkout, with the tap cloned beside it:

```bash
version=1.0.0-alpha.1
gh release download "v$version" -R gladoffice/gladoffice -p 'SHA256SUMS*' --dir ../brew-check --clobber
minisign -Vm ../brew-check/SHA256SUMS -P "$(node apps/desktop/scripts/release-assets.mjs --app-key)"  # its comment names this version
mkdir -p ../homebrew-tap/Casks
node apps/desktop/scripts/homebrew-cask.mjs "$version" ../brew-check/SHA256SUMS > ../homebrew-tap/Casks/gladoffice.rb
git -C ../homebrew-tap status --short        # Casks/gladoffice.rb (or Casks/) and nothing else
git -C ../homebrew-tap add Casks/gladoffice.rb
git -C ../homebrew-tap commit -m "GladOffice $version"
```

Before the push, on a Linux computer with Homebrew (the first time all of it, later the first
two commands and the last):

```bash
brew tap gladoffice/tap "$(realpath ../homebrew-tap)"      # the local clone, with the commit above
brew style gladoffice/tap/gladoffice && brew audit --cask gladoffice/tap/gladoffice
brew install --cask gladoffice/tap/gladoffice              # start it from the menu, open a .docx with it
brew uninstall --cask gladoffice/tap/gladoffice            # the app and its menu entry go, ~/.config/GladOffice stays
brew untap gladoffice/tap
```

Then `git -C ../homebrew-tap push`, and `brew install --cask gladoffice/tap/gladoffice` works for
everyone. A fault that `brew style` or `brew audit` names is mended in
`apps/desktop/homebrew/gladoffice.rb`, never in the tap alone
([spec/desktop.md](spec/desktop.md), Homebrew).

### Flatpak

Not released yet: the first time needs the Pages project below and a green run. After a desktop
release with Linux ([spec/desktop.md](spec/desktop.md), Flatpak):

```bash
tag=v1.0.0-alpha.1
gh workflow run desktop-flatpak.yml -R gladoffice/gladoffice --ref main -f tag=$tag -f repository=true
```

`build` makes the Flatpak from the tag's published `.deb`, installs it and starts it; without
`repository` the run ends there and is only a test. `repository` waits for your approval (the
Environment `desktop-release`, for the apt key) and publishes nothing: it leaves two artifacts, put
online by hand, the assets first, as the site leads to them:

```bash
gh run download <run id> -R gladoffice/gladoffice -n gladoffice-flatpak-assets -D flatpak-assets
gh run download <run id> -R gladoffice/gladoffice -n gladoffice-flatpak-repository -D dist-flatpak
gh release upload "$tag" -R gladoffice/gladoffice flatpak-assets/*
npx wrangler pages deploy dist-flatpak --project-name gladoffice-flatpak --branch main
flatpak install --user https://flatpak.gladoffice.com/gladoffice.flatpakref   # as a user does
```

Keep the assets of the release before: an update that began before the deploy still asks for them.

## The web build's manifest and provenance

Owner decisions, 2026-11-28. Every release says what gladoffice.com should serve and where
that came from, so anyone can check that the live sites hold the files GitHub built from the
tag. Byte-for-byte reproducible builds are not a goal (owner decision, 2026-11-28): the proof
is the attestation of the build that was deployed, not a rebuild.

**The build and the deploy.** `.github/workflows/release-web.yml` runs on a `v*` tag, behind
the release gate (`release-gate.yml`, as `desktop-release.yml` does), on GitHub's runners:

1. `build` builds the tag's commit with every pack, the office converter pinned in
   `apps/desktop/converter.json` (downloaded from its release in `gladoffice/assets`, the `packs.json` `"repo"`, and checked against its
   SHA-256, as the desktop release does) and the production addresses of
   [deploy-cloudflare.md](deploy-cloudflare.md) step 5 (`bun run build:site`), runs the deploy
   guard `check-deploy` (it runs `check-web-build`), writes the manifest, packs the deployed folders into
   `gladoffice-web.tar.gz` and keeps it with the manifest as the workflow artifact
   `gladoffice-web` (90 days). It deploys nothing.
2. `provenance` attests the manifest and the tarball with GitHub artifact attestations
   (`actions/attest-build-provenance`, pinned by commit; no key to keep). The attestation
   names the repository, the workflow file, the tag and the commit. A repository must be
   public for it (the repository will be). It publishes nothing: the manifest goes on the
   release only once that build is live (`publish`, below).

3. `on-main` fails a tag whose commit is not in `main` (the compare API: behind or
   identical), before anyone is asked to approve anything; such a tag is built and attested
   but never deployed, and its release gets no web manifest.
4. `deploy` runs for a `v*` tag only, after `provenance` and `on-main`, in the GitHub
   Environment `production`: its required reviewer (the owner) approves each deploy, and the
   two secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` belong to that environment
   alone ([deploy-cloudflare.md](deploy-cloudflare.md), step 4 has the one-time setup and
   the token's scopes). The concurrency group `production-deploy` lets one deploy run at a
   time across all tags and never cancels a waiting one. The job reads the repository and
   the attestations and writes nothing (`contents: read`, `attestations: read`). It runs only
   the manifest tool, `gh` and wrangler, pinned to 4.169.0 like the root
   deploy scripts, and no install, cache or build step. In order:
   1. check out the tag, without the token kept in git and sparse: `package.json`,
      `tools/release-manifest.mjs`, `tools/ci/keep-earlier-releases.sh`, the live check's and
      wrangler's own files and the `wrangler*.toml` files only;
   2. download the artifact `gladoffice-web` of this run and run `gh attestation verify` on
      the tarball and on the manifest: built by `release-web.yml` of this repository, from
      this tag (`--source-ref`) and this commit (`--source-digest`);
   3. unpack the tarball and run `release-manifest.mjs --check .` against the attested
      manifest: every file, and no extra file in a deployed folder;
   4. keep the files of earlier releases (`tools/ci/keep-earlier-releases.sh`): the hashed files
      of the last ten (Files of earlier releases, below) and the previous release's content
      pages. For the pages, the newest other `v*` release with a web
      manifest is taken from the Releases, which is the last build that went live (`publish`,
      below; none on a first release, and releases without a manifest, which never went live,
      are passed over), its manifest asset is downloaded and verified with `gh attestation verify`,
      and `release-manifest.mjs --carry-over` fetches the files it lists for
      `dist-usercontent/` that this build does not write from the live site, checks each
      against that manifest's hash and adds them to the folder, all or none (a page that
      differs fails the job; one not on the site is only reported). The rules of the pages it
      keeps are appended to the new `_headers`, from the previous release's
      `page-headers.<hash>.json` (each page's `_headers` lines, written by the build, named by
      its content), carried and checked like a page, so it stays on the site and a deploy that
      stopped after this folder's upload can be retried; a carried page without its rule
      would get the site-wide `default-src 'none'; frame-ancestors 'none'`. One release back, never
      further: this is what keeps a window open on the previous release working, as step 6 of
      [deploy-cloudflare.md](deploy-cloudflare.md) asks, since a Pages upload replaces the
      site's files. These pages are not in this release's manifest (the live check lists no extra
      file of a site); each is vouched for by the previous release's attested one;
   5. in one step, which alone holds the two secrets: refuse to start unless all nine asset
      folders are there, then `wrangler pages deploy` each of `dist-font` → `dist-font1` →
      `dist-img` → `dist-img1` → `dist-img2` → `dist-tmpl` → `dist-styles-thumb` →
      `dist-styles-preview` → `dist-usercontent` to the Pages project
      `gladoffice-<subdomain>` with `--branch main` (the production deployment), then
      `wrangler deploy` the style site's, the Help site's, the docs' and the app's Worker, the
      order of `bun run deploy` ([deploy-cloudflare.md](deploy-cloudflare.md), steps 6 and 8);
   6. check all ten live hosts against the manifest, up to three times 30 s apart (a site can
      need a moment to serve the new files everywhere), and gladoffice.com once more against
      `gladoffice-kept-manifest.txt`, the list of `dist` with the kept files that step 4 wrote;
      the job fails loudly with the files that differ when the last try does not match;
   7. check that the app can frame the live content pages (`node tools/smoke-deploy.mjs --only
content-site-headers`, tried as often): each page's final answer, redirects followed,
      has its own policy, and nothing else there can be framed. A failure of 6 or 7 leaves the
      deploy live, rolls nothing back and stops `publish` and the npm job. **Re-run the failed job
      (6, 7 or `publish`) until it is green before another version is tagged**: without its
      manifest on the release the next deploy takes this one for never live and drops its files.
5. `publish`, only once `deploy` has succeeded (`contents: write`, the only job that writes to
   the release), attaches `gladoffice-web-manifest.txt`, `gladoffice-web-assets.tar.gz` (the build's
   `dist/assets/`, for later deploys to keep) and the build's `THIRD-PARTY-NOTICES.txt` (from the tarball's `dist/licenses/`, checked against the
   manifest's hash; the repository keeps no copy) to the tag's GitHub Release, which the
   first of the two release workflows creates if it does not exist yet, never marked latest
   (`--latest=false`: GitHub's latest release is always a desktop release, which the Install
   dialog and the README's links rely on). So a release carries a web manifest only when that
   build is what went live: a deploy that was refused, failed or never ran (a tag off `main`)
   publishes none, and a rebuild of a deployed tag replaces its manifest only when the new build
   is live. The newest `v*` release with a manifest is therefore the last deployed build, the
   one step 4.4 carries pages from (it skips releases without one).

A run by hand without a tag (`gh workflow run release-web.yml --ref <branch>`) builds and keeps
the artifact but attests and deploys nothing; `skip-release-suite` is the owner's emergency
skip, as for `desktop-release.yml`.

**The manifest.** `gladoffice-web-manifest.txt` has one line for every file of every deployed
folder (`dist`, `dist-styles`, `dist-help`, `dist-docs`, the asset sites and `dist-usercontent`,
[deploy-cloudflare.md](deploy-cloudflare.md) step 5, `_headers`, `_redirects` and dotfiles
included): the file's SHA-256 in lower-case hex, two spaces, and its path from the repository
root (`dist/index.html`, `dist-tmpl/templates/…`), with `/` separators. The lines are sorted by
path in byte order (`LC_ALL=C sort`), end in `\n` and there is no header, so the same
files always give the same manifest and `sha256sum -c gladoffice-web-manifest.txt` checks a
folder that holds them. A file name with a line break is refused.

**The tool.** `tools/release-manifest.mjs` uses Node's standard library only and runs alone,
from a copy of the file:

```bash
# write (the workflow does this; no folder named means all twelve, and each must exist)
node tools/release-manifest.mjs --out gladoffice-web-manifest.txt [FOLDER ...]

# check the live sites, one address each (a site answers for the folders it serves)
node tools/release-manifest.mjs --check https://gladoffice.com/ https://tmpl0.gladoffice.com/ \
  https://img0.gladoffice.com/ https://img1.gladoffice.com/ https://img2.gladoffice.com/ \
  https://font0.gladoffice.com/ https://font1.gladoffice.com/ https://thumb0.gladoffice.com/ \
  https://preview0.gladoffice.com/ https://usercontent.gladoffice.com/ \
  --manifest gladoffice-web-manifest.txt
# check a local copy: a folder that holds the deployed folders by name
node tools/release-manifest.mjs --check ./unpacked --manifest gladoffice-web-manifest.txt

# add the previous release's pages of one folder to this build's (the deploy job does this)
node tools/release-manifest.mjs --carry-over previous-manifest.txt --folder dist-usercontent
```

`--check` takes any number of targets, each an `http(s)` address or a directory.
A **directory** holds the manifest's folders as subfolders (a checkout, an unpacked
tarball); the folders it lacks are named and not checked, and a file in a folder the manifest
does not list is reported as extra. An **address** is read file by file (`<address><path inside
the folder>`, redirects followed, the response body as served, decompressed); it is a site of
the table `SITES` in the tool (the folders of [deploy-cloudflare.md](deploy-cloudflare.md)
step 5 and their addresses), and `--folder NAME` (repeatable) names the folders of any other
address or directory instead: such a target serves that folder's files at its root (`--check
http://127.0.0.1:4179/ --folder dist`, `--check ./dist --folder dist`). The style site, the
Help site and the docs (`dist-styles`, `dist-help`, `dist-docs`) are Workers of their own on
gladoffice.com, which answer only their routes (`sitemap-<section>-*`, `[/<lang>]/<section>` and
what is under it); the app's Worker answers every other path. So a page of theirs is read at
the address its Worker serves it (`help.html` at `/help`, `de/help.html` at `/de/help`,
`styles/index.html` at `/styles/`), their not-found page `404.html` through a path under
their route that no build writes (status 404 and that page's bytes), and a file whose address
no route of its Worker takes is a problem, never skipped (`a section Worker's pages are read
on its own routes and its not-found page through a missing path`). `_headers` and
`_redirects` are not served by any host and are skipped on an address. `--concurrency N`
(default 16) sets the parallel reads, `--sample N` checks about N files spread evenly over the
sorted list (a spot check of a site with tens of thousands of files), and `--manifest FILE`
defaults to `gladoffice-web-manifest.txt`. It prints one line for each file that is missing,
differs, is extra or could not be read (the first 50), then a summary, and exits 1 on any
problem; a server error or a dropped connection is tried again twice before it counts. On the
content site it also compares the headers each page ends with, redirects followed, with the
build's `page-headers.<hash>.json` (`WRONG HEADERS`): the right file under the wrong policy is
a frame no browser shows. `--carry-over MANIFEST --folder NAME` (one folder; `--from URL`
defaults to the folder's site, `--from DIR` reads a copy on disk that must hold every file,
`--under PATH` takes only the files under that path of the folder, `--root DIR` defaults to the repository) fetches the files of that
previous manifest's folder that the folder under the root lacks, checks each against its hash
and writes it there; a file that differs or cannot be read stops it with nothing written,
one that is not on the site is listed and skipped, and `_headers` and `_redirects` are never
fetched.

**Anyone can verify a release:**

```bash
gh release download v1.0.0-alpha.1 -R gladoffice/gladoffice -p gladoffice-web-manifest.txt
gh attestation verify gladoffice-web-manifest.txt -R gladoffice/gladoffice \
  --signer-workflow gladoffice/gladoffice/.github/workflows/release-web.yml
node tools/release-manifest.mjs --check https://gladoffice.com/ --manifest gladoffice-web-manifest.txt
```

The first command is the release's list, the second proves that GitHub's workflow, from the
tag, made it, and the third proves the live site serves exactly those files. What a
difference means: the owner deployed another build, a deploy is half done, an older file is
still in a cache, or a Cloudflare feature rewrites pages (Email Address Obfuscation and
Rocket Loader change the bytes of HTML; they stay off,
[deploy-cloudflare.md](deploy-cloudflare.md) step 1). A deploy that does not match is a
failed release check; do not edit the manifest.

**The same from the command line** (`gladoffice verify-site <url> [--all] [--manifest <file>]`,
`packages/cli/src/commands/verify-site-run.ts`): for a person who has the CLI and no checkout.

- It runs this tool's own `checkManifest`, so there is one comparison. Budget: 200 lines
  without tests.
- The list is that of the newest GitHub release that has one, asked of GitHub's API: not
  `releases/latest`, which is a desktop release. `--manifest` takes a file instead, such as one
  `gh attestation verify` proved; the command itself proves only what GitHub's TLS does.
- By default it checks what a browser runs: `.js`, `.mjs`, `.css`, `.html` and `.wasm`, and
  the content pages' header rules, without the help, docs and style sections (about 3,900 of
  gladoffice.com's 42,000 files). `--all` checks every file the address serves.
- Any address on one of `SITES` means that site; any other address is a copy of the app
  (`dist`).
- A difference exits 2 (`invalid_file`) with the first 50 problems in `detail.problems`; a site
  or a list that cannot be read exits 3. One file is read first, so a dead address is said at
  once.
- No MCP tool: it is a person's check, and the tool list is at its cap.

Acceptance (`packages/cli/tests/verify-site.test.ts`): `verify-site compares the app's code
with the newest release that has a file list`, `verify-site --all checks every file the address
serves`, `a changed and a missing file exit 2 and are named`, `verify-site takes a downloaded
list and a copy of the app on another host`, `an address, a list or a site that cannot be read
is said at once`.

Acceptance (`tools/tests/release-manifest.test.mjs`): `the manifest has one line for every
file of every folder: its SHA-256 and its path, sorted by bytes`, `sha256sum reads the
manifest`, `the manifest does not depend on the order files are read or the folder they are
in`, `a missing deployed folder, a symbolic link and a file name with a line break are
refused`, `a manifest is parsed back, and a malformed, duplicate or unsorted line is
refused`, `a local copy that matches passes, one that changed, lacks or adds a file fails`,
`the previous release's pages that the new build does not write are carried over, verified
against its manifest`, `a page that differs from the previous manifest or cannot be read is
not carried over, and nothing is written`, `the command line carries over the previous
release's pages from the site and exits 1 on a page that differs`, `an earlier release's files
under one path come from the site or a copy on disk, which must hold them all`, `a folder that is not
unpacked is named and not checked`, `a site is checked file by file,
with redirects followed and special characters in a path escaped`, `a changed file, a 404 and
a failing server are found on a site; a flaky one is tried again`, `a site does not serve
_headers and _redirects`, `a known site names its folders, an unknown one needs --folder`,
`--sample checks every n-th file of the sorted list`, `the tool's table of deployed folders is
the runbook's and the Workers'`, `the command line writes and checks a manifest and exits 1
on a difference`; and in `tools/tests/release-web-workflow.test.mjs`: `the web release builds
with the runbook's addresses behind the gate and keeps Cloudflare out of the build`, `the web
release carries the desktop release's pinned office converter, checked against its hash`, `the
manifest and the tarball are attested by their digests, and the manifest goes on the release
only once that build is live`, `the tarball holds the folders the manifest lists`, `the deploy job runs only for a v
tag on main, in the production environment, one at a time`, `the deploy job verifies the
attestation and every file before it uploads anything, and runs nothing else`, `the
Cloudflare secrets reach only the deploy step, and the targets follow the runbook's order`,
`the files of earlier releases are kept: a step without a secret, between the check of the
build and the uploads`, `a deploy puts back the hashed files of the last ten releases that went
live, each checked against its manifest`, `the live sites are checked after the deploy against the manifest, and a mismatch
fails the job`, `the live content pages are checked last, and a page the app cannot frame fails
the job`, `the workflow and the root deploy scripts pin the same wrangler, and the runbook names
the projects`, `every action is pinned by commit`.

### Files of earlier releases

A window that was open before a deploy, and a returning visitor whose service worker still
answers with its own release, load their release's hashed files on first use: the code that
saves a picture, that writes a recovery copy, that opens another editor. A deploy replaces the
app's files as a whole, so without this step that code is gone and the work in the window
cannot be saved (seen after dev.4, 2026-12-23: 1,299 of dev.1's 3,629 files were gone).

`tools/ci/keep-earlier-releases.sh <tag>` runs in the `deploy` job after the build was checked and
before anything is uploaded. It takes the ten newest other `v*` releases that have a web
manifest, so only builds that went live, and verifies each manifest's attestation. Of each it
puts every file under `dist/assets/` that this build lacks into `dist/`, checked against that
manifest's hash. The files come from `gladoffice-web-assets.tar.gz` on that release (`publish`
attaches it) or, for a release without the archive, from the live site. One release adds
about 1,300 files and 50 to 70 MB (measured with dev.4's), so ten make a `dist/` of about 4,100 files
one of 17,000; a Worker takes 100,000.
Only `assets/` is kept: the other folders are either the same between releases or named by their
content and too heavy (the converter, models), and no save or recovery needs an old one.

- **Stops the deploy** (nothing is uploaded yet, the live site stays as it is): a lookup or
  attestation that fails, a file whose content is not the manifest's, an archive that lacks a
  file, more than 99,000 files. For a bad archive, delete that asset from its release and run the
  job again: the files then come from the live site.
  A manifest that no longer verifies (its attestation names another tag, or is gone) stops every
  deploy: delete that manifest from its release, and the release is skipped, its files with it.
- **Only a warning**: a file that no archive holds and the live site no longer has. Stopping
  would hold up every later release for a file that cannot come back.
- **Never replaced**: a file of this build. If an earlier release had other content under the
  same name, the log says `OTHER CONTENT` and this build's file stays.

**A withdrawn release's scripts stay online** under their own addresses for ten releases, which
nothing new links to. To take them down (a security fault in them), delete that release's
`gladoffice-web-manifest.txt`: the next deploy skips it, and its open windows lose their files.

**Rollback.** Run the older tag's `release-web.yml` deploy again: the step then keeps the newer
releases' files too, so windows of the withdrawn release go on working. A run uses the workflow
of its own tag, so this holds for tags from `v1.0.0-alpha.0.dev.5` on; an older tag's deploy, like
`wrangler rollback`, brings back that release's files alone, and windows of the withdrawn release
lose theirs until the next deploy with the step.

## The npm package

Decision 2026-12-21: from `1.0.0-alpha.0.dev.2` on, the `gladoffice` npm package
(`packages/cli`) is published by `release-web.yml`, never by hand and never by an agent
(docs/spec/architecture.md, Releases and version numbers). The tag's version check
(`tools/ci/release-check.mjs`) covers `packages/cli/package.json`.

- From `1.0.0-alpha.0.dev.3` on (decision 2026-12-21; docs/spec/native-compute.md, The command
  line) the CLI's native addon ships in six platform packages beside it, each holding
  `gladoffice.node`, `LICENSE`, `README.md` and `licenses/` (the addon's crate notices for its
  target), with `os`, `cpu` and on Linux `libc: ["glibc"]`, so npm installs only the one that
  matches: `@gladoffice/cli-linux-x64`, `@gladoffice/cli-linux-arm64`,
  `@gladoffice/cli-darwin-x64`, `@gladoffice/cli-darwin-arm64`, `@gladoffice/cli-win32-x64`
  and `@gladoffice/cli-win32-arm64` (the list: `packages/cli/native/platforms.json`). None is
  a workspace or committed.
- `cli-native` (Linux and Windows) and `cli-native-macos` (the reusable `cli-native.yml` twice,
  beside `build`) build each addon on its
  platform's runner, load it, run the CLI's native tests against it, write its notices and
  pack its package with `packages/cli/scripts/native-packages.mjs platform`, kept as the
  artifact `gladoffice-cli-<os>-<arch>` (`gladoffice-cli-<os>-<arch>.tgz`). Try all six before a
  tag with `gh workflow run cli-native.yml --ref main` (about 15-30 minutes; nothing is
  published).
- `build` packs the package once (`npm pack` in `packages/cli`; `prepack` builds it), adds the
  six platform packages at its own version, exactly, as `optionalDependencies` to an unpacked
  copy (`native-packages.mjs cli`; never to `packages/cli/package.json`) and packs that copy
  again, with the same files, as `gladoffice-cli.tgz`; then once more with the four Linux and
  Windows packages alone, as `gladoffice-no-macos.tgz`, and checks that nothing but
  `optionalDependencies` differs. Both are kept in the artifact `gladoffice-cli`.
  `cli-provenance` attests both and the four platform tarballs, `cli-provenance-macos` the two
  macOS ones, apart from `provenance` (the web tarball and the manifest), so a Linux or
  Windows package that fails to build holds back only `npm`, never the web deploy, and a
  macOS one holds back nothing.
- **Without a Mac** (decision 2026-12-22): GitHub can keep a macOS job queued for hours, so
  `npm` does not wait for one. When it runs (after your approval) it looks once whether both
  macOS packages of this run are there and attested. If so, it publishes all six and
  `gladoffice-cli.tgz`. If not (red, cancelled, still queued, or only one of the two), it
  publishes the four and `gladoffice-no-macos.tgz`, and says so in a warning and in the run's
  summary: on macOS that version runs on WASM, which is slower. This stays so
  for that version: its macOS packages are never published later, by a rerun either, and the
  next version brings them back. To have them in, look at `cli-provenance-macos` before you
  approve `npm`. `gladoffice` never names a package that is not on npm: `npm install` skips a
  missing optional package, but npm 11 writes a lockfile without it that its own `npm ci` then
  refuses, on every system (tested 2026-12-22 with npm 11.21.3; npm 10 accepts it).
- `npm` runs only after `deploy` and `cli-provenance` succeeded, in the Environment `npm`, with `id-token: write`
  and nothing else that writes. npm checks only the repository, the workflow file's name and
  the environment, so a tag whose edited `release-web.yml` skipped `production` could
  otherwise publish unapproved: the Environment `npm` has its own required reviewer, and the
  job waits for a **second approval of the same run, given after the deploy**. Approve it on
  the run page (Review deployments › `npm` › Approve), or with
  `gh api -X POST repos/gladoffice/gladoffice/actions/runs/<run id>/pending_deployments -F 'environment_ids[]=<npm environment id>' -f state=approved -f comment=npm`
  (the id from `gh api repos/gladoffice/gladoffice/environments --jq '.environments[] | select(.name == "npm") | .id'`).
  The environment is not `production`, so the job never sees the Cloudflare secrets.
- It verifies the attestation of every tarball (this workflow, this tag, this commit; one that
  exists and does not verify is an error for macOS too),
  checks before publishing any that each is the tag's version, that each platform package has
  its name and that `gladoffice` names exactly those at that version, installs npm 11.21.3
  (trusted publishing needs 11.5.1, dist-tags over OIDC 11.21.0) and publishes the
  platform packages in `platforms.json`'s order, then `gladoffice`, so its optional
  dependencies resolve the moment it appears: each with
  `npm publish <tarball> --tag <channel> --access public`, the channel being the prerelease's name
  (`alpha`, `beta`) or `stable` for a plain release: no build, no token, and npm adds the
  provenance statement itself (public repository, cloud runner). Then `latest`, which
  `npx gladoffice` installs, moves to this version (`npm dist-tag add … latest`) only when
  it is newer by SemVer than npm's current `latest`. So `alpha` and `latest` both name a
  new Alpha build, and a version published out of order never takes `latest` back. Each
  platform package follows the same rule; its `latest` is the placeholder until the first
  real version moves it.
- A rerun is safe: a version already on npm is not published again (npm would refuse it), so
  a run that stopped after some platform packages publishes the rest and then `gladoffice`;
  the job only moves `latest` again, under the same rule. A red `npm` job leaves the web release
  live: read the log, fix the cause (usually the npm-side setup below) and run the failed job
  again.

**One-time setup** (the owner, right before the first tag that publishes: npm lets a new
trusted publisher configuration complete its first publish within 2 days, after which it
expires and can no longer be used or edited):

1. npmjs.com › package `gladoffice` › Settings › Trusted publishing › GitHub Actions:
   Organization or user `gladoffice`, Repository `gladoffice`, Workflow filename
   `release-web.yml` (the file name only), Environment name `npm`; Allowed actions: allow
   `npm publish` and `npm dist-tag`. Save.
2. GitHub › gladoffice/gladoffice › Settings › Environments › New environment `npm` (the
   job would create it unprotected): Required reviewers › the repository admin (as for
   `production`), no secrets; Deployment branches and tags › Selected branches and tags › add
   the tag rule `v*`.
3. After the first publish from the workflow worked: the package's Settings › Publishing
   access › "Require two-factor authentication and disallow tokens", and revoke any npm
   access token made for GladOffice. Trusted publishing keeps working; a token no longer can.

**One-time setup of the six platform packages** (before the first tag whose version
publishes them, `v1.0.0-alpha.0.dev.3`). npm can configure trusted publishing only on a
package that exists, so each is first published by hand as a placeholder, version
`0.0.0-placeholder.0`, with no binary, under the dist-tag `placeholder` (as the first version
it also becomes the package's `latest`; `gladoffice` names exact versions, so nothing installs
it, and the first release moves `latest` past it). All steps within the 2 days before that tag:

1. npmjs.com: the organization `gladoffice` must exist (the `@gladoffice` scope), with your
   account as an owner. Sign in to the npm CLI with that account (`npm login`, two-factor).
2. Publish the six placeholders the release preparation packed (for `dev.3`:
   `../tmp/clinative/placeholders/`, whose `PUBLISH.md` lists the commands), each
   `npm publish <tgz> --access public --tag placeholder`.
3. For each of the six packages: npmjs.com › package › Settings › Trusted publishing › GitHub
   Actions, with the same fields as `gladoffice`: Organization or user `gladoffice`,
   Repository `gladoffice`, Workflow filename `release-web.yml`, Environment name `npm`;
   Allowed actions: allow `npm publish` and `npm dist-tag`. Save.
4. After the first release published them: step 3 of the setup above (two-factor and no
   tokens) for each of the six, and `npm logout`.

A trusted publisher whose first publish does not come within 2 days expires: if the tag waits
longer, delete the expired entry and add it again. The same holds for the two macOS packages
when their first release goes out without them: delete and add their trusted publishers again
within the 2 days before the next tag, or that tag's `npm` job fails at the first of them.

Tests in `tools/tests/release-web-workflow.test.mjs`: `the npm job publishes the attested CLI
package after the deploy, with an OIDC token and no stored one`, `the npm publish runs once
per version under its channel, and latest moves only forward by semver`, `macOS never holds up
the npm publish: without both packages, gladoffice goes out naming the other four`, `the CLI's platform
packages come from cli-native.yml, one runner each, and go out before gladoffice`,
`cli-native.yml's matrix is platforms.json, or the platforms a caller names`; the packing
script in `packages/cli/tests/native-packages.test.ts`.

## What keeps a record valid

`tools/ci/release-gate.config.json` decides, and `tools/ci/tests/release-gate.test.mjs`
tests it. A changed file is a **product file**, which needs a new suite run, when it is:

- in `apps/`, `packages/`, `patches/`, `e2e/`, `tools/`, `fixtures/`, `skills/` or `.github/`
  and not Markdown: code, styles, config, templates, translations, library data, pictures,
  fonts, fixtures and tests all count;
- the shipped Markdown of `packages/stylepick/ai/` and `skills/`;
- at the root, a config file (`.json`, `.lock`, `.ts`, `.js`, `.mjs`, `.toml`, `.yml`, and
  `.nvmrc`): `package.json`, `bun.lock`, `wrangler*.toml` and the like.

Everything else never invalidates a record: `docs/`, `TODO.md`, `README.md`, `AGENTS.md`,
other Markdown, `.status/` and notes. A product file in the sites' own paths
(`apps/styles-site/`, `e2e/styles-site/`, `wrangler.styles.toml`, `wrangler.help.toml`,
`wrangler.docs.toml`) is a **site file**: when every product change since the full or
lite record is one, a green Release suite (sites) on a later commit covers it. Any other
product change needs full or lite again. A renamed or moved file counts at both of its
paths, so a file moved out of the product (`apps/web/public/x` to `docs/x`) is still a
product change.

The gate prints which run and commit it accepted and what changed since, or what to
trigger.

## Owner's skip (emergencies only)

The skip is an input of the release, never text in a commit (a commit or a merge can quote
any marker): on GitHub, run the desktop release on the tag by hand with the input
`skip-release-suite` (`gh workflow run desktop-release.yml --ref <tag> -f
skip-release-suite=true`; a tag push alone never skips); for the local deploy,
`RELEASE_GATE_OWNER_SKIP=1 bun run deploy`. The gate then passes without a release-suite
record; the push tier is still checked. Only the owner uses it, for an emergency fix that
cannot wait for a suite; anyone with write access can start a run with it, but nothing such
a run builds is published without the owner's approval: the web deploy waits in the
Environment `production`, the desktop release's `updates` job in `desktop-release`. The gate prints
`WARNING release suite skipped by owner`, the local deploy shows the same, and the
desktop release warns and writes "Release suite skipped by owner" into the GitHub
release's notes. Trigger the suite afterwards anyway.

## Release checks still done by hand

- **Lighthouse performance: Alpha report-only; Beta restores ≥ 95** (owner, 2026-11-22).
  During Alpha the release suites run `tools/lighthouse-pages.mjs` with
  `--perf-report-only`: performance is printed in the table but never fails the job;
  accessibility, best practices and SEO still must reach 95. For Beta, remove the flag
  from the `lighthouse` and `sites` jobs in `.github/workflows/release-suite.yml`.
- **Performance on an idle machine** (from Beta, once performance gates again), when the
  full suite's Lighthouse fails on performance alone and nothing that loads first changed: `node tools/lighthouse-pages.mjs
<preview url> --runs 3`, with no build, test or benchmark running
  ([spec/quality.md](spec/quality.md) › Release checks).
- **Lighthouse LCP check** (owner, 2026-11-26; before every formal release, by hand): the
  final production build, on an idle machine, Lighthouse with the mobile and desktop presets,
  three runs each, on Home and each editor's first open (`/#/new/<type>`, 13 pages: 78 runs,
  about 30-45 min, an estimate until the first real run). **Target: the median mobile LCP is at
  most 3.0 s on every page for Alpha** (owner decision, 2026-12-14, replacing 2.5 s:
  Lighthouse's simulated LCP counts the initial scripts before the first paint, and starting them
  after it is not wanted, 2026-12-31; [perf.md](perf.md) › Heading in the HTML);
  a page over it is listed with its cause. The Alpha RC measurement is in
  [perf.md](perf.md) › Lighthouse LCP check, Alpha RC (2026-12-14). One command does it, and
  refuses to start on a busy machine:

  ```bash
  # 1. the release commit, clean, with its pictures and fonts
  git status --short                                   # nothing
  bun install --frozen-lockfile && bun run assets:fetch
  # 2. the production build with the converter, as the deploy has it (the deploy's address
  #    variables stay unset: the sites they name are not online before the first deploy)
  GLADOFFICE_CONVERT_DIR=../convert-release-2026-11-13/convert flock ../tmp/build.lock bun run build:web
  node tools/check-web-build.mjs
  # 3. nothing else running: no build, test, E2E, benchmark or other agent (idle load is
  #    about 0.5-0.75; the command stops at a 1-minute load over 1.5)
  cat /proc/loadavg
  # 4. the check: serves dist/ with `vite preview` on 4174, measures with the local Chrome
  #    (CHROME_PATH, else /usr/bin/google-chrome, else Playwright's Chromium), stops the server
  node tools/release-lcp-check.mjs
  ```

  It prints, and keeps in `../tmp/lcp-release-<date>-<time>/lcp.md` beside every Lighthouse
  JSON report, a header (commit, Lighthouse and Chrome versions, cores, load before and
  after), the four-category table of the release suite and docs/perf.md's table: per page the
  median mobile LCP (s), TBT (ms), CLS and score, and the desktop LCP and score. Exit 0 means
  every mobile LCP is within 3.0 s and accessibility, best practices and SEO are at least 95
  (performance is report-only during Alpha; Beta removes `--perf-report-only` from
  `lighthouseArgs` in the script, as from the release suite); exit 1 lists the pages over
  (`mobile LCP over 3.0 s: <page> <s>`), exit 2 means the machine was not idle. Measure part
  of it with `-- --only home,music` after the options (`--runs 1` for a trial).

  Then record it: paste the header and the LCP table into [perf.md](perf.md) under a new
  heading "Lighthouse LCP check, <release> (<date>)". For a page over 3.0 s, name the cause
  from its mobile reports (`<page>-mobile-<n>.json`: the audits `lcp-breakdown-insight` and
  `lcp-discovery-insight` say which phase is long, the main-thread and network audits what
  fills it) and open a TODO item; the target is the owner's, so a page over it is reported,
  not waved through. Repeat once on the real hosting after the first deploy:
  `node tools/release-lcp-check.mjs --url https://gladoffice.com` (the same machine rules).
  Without Lighthouse (no `node_modules`), do it by hand in Chrome DevTools: a new Incognito
  window, DevTools › Lighthouse, Mode "Navigation", Device "Mobile", only Performance, then
  "Desktop"; open each page of `PAGES` in `tools/lighthouse-pages.mjs` three times (clear site
  data between runs), read LCP, TBT and CLS from the Metrics, take the median of three.

- **HyperFrames lint** (decision 2026-12-31; before a release that changed the HyperFrames export,
  by hand, never in code or CI): HyperFrames' own linter on what the fidelity harness exports. The
  CLI is the version `tools/hyperframes-fidelity/package.json` names, installed only there; no other
  download. The harness builds its page, so not beside another build:

  ```bash
  (cd tools/hyperframes-fidelity && npm ci --no-audit --no-fund --ignore-scripts)    # once
  TMPDIR=~/.cache/gladoffice-e2e-tmp node tools/hyperframes-fidelity/run.mjs ../tmp/video-hf
  export HYPERFRAMES_NO_TELEMETRY=1 HF_CLI_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1
  for dir in ../tmp/video-hf/*/hf; do
    echo "== $dir"; node tools/hyperframes-fidelity/node_modules/hyperframes/bin/hyperframes.mjs lint "$dir"
  done
  ```

  No sample has a video inside an element's time: save one from the Video editor (Save As,
  HyperFrames Composition), unzip it into `../tmp/video-hf/video/hf` before the loop, and watch it once with the
  CLI's `render`. Write the version, the errors and the warnings into
  [spec/video.md](spec/video.md) (5, Contract); an error becomes a TODO line.

- **Screen-reader spot checks** (owner, before every formal release, while the full suite
  runs): the five checks in [spec/quality.md](spec/quality.md) › Release checks › Screen
  readers (Home, opening Docs, the Docs ribbon, Settings, Save As), with VoiceOver and Safari
  on macOS and NVDA with Firefox or Chrome on Windows, in English and one other language.
- The rest of [spec/quality.md](spec/quality.md) › Release checks: a real AI provider with
  each key, saving in place in Chrome or Edge, installing as a PWA, the desktop bundles on
  each system, and Cloudflare's statistics features off.
