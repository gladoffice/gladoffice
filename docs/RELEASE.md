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
| Alpha, Beta (the named pre-releases)                  | `v1.0.0-alpha.N`, `v1.0.0-beta.N`          | Release suite (full)    |
| 1.0.0 Stable, every later minor or major              | `v1.0.0`, `v1.1.0`, `v2.0.0`, any `vX.Y.0` | Release suite (full)    |
| a patch                                               | `vX.Y.Z` with Z > 0                        | full or lite            |
| a tester build (any other pre-release)                | `v1.0.0-rc.1`, `v1.0.0-alpha.1.test.2`     | full or lite            |
| a deploy of a commit without a version tag            | none                                       | Release suite (full)    |
| only site files changed since the full or lite record | as above                                   | that record, plus sites |

Release names are Alpha, Beta and 1.0.0; never "v1" or "v2" in prose. A tester build sorts
after the release it follows and before the next one (`1.0.0-alpha.1` <
`1.0.0-alpha.1.test.2` < `1.0.0-alpha.2`), as the desktop updater compares.

## The runbook

1. **Choose the release commit** on `next`, fast-forwarded into `main`: every batch for the
   release merged, `bun run test:affected` clean, and the local all-browser E2E run done
   (AGENTS.md › Commands).
2. **Push** `main`. The push tier (`ci.yml`, `web.yml`) runs on it by itself, about 25 min.
3. **Trigger the release suite early**, such as the evening before, so it runs overnight:
   Actions › Release suite (full) › Run workflow on `main`, or
   `gh workflow run full.yml --ref main`. Full for a formal release (Alpha, Beta, 1.0.0,
   every minor or major), about 5-8 h; `release-lite.yml` for a patch or a tester build,
   about 2-3 h. Both are estimates until the first real runs. After site-only edits
   (Knowledge text, style pages) trigger `release-sites.yml` instead, about 30-60 min. A
   failed run opens the issue "Release suite (<level>) failing"; fix, push and trigger again.
4. **The green run is the record.** After it, a change that touches no product file keeps
   it valid (below); anything else needs a new run of the suite.
5. **Tag** the commit (`git tag v1.0.0-alpha.1 && git push origin v1.0.0-alpha.1`). The tag
   starts `desktop-release.yml`, whose first job is the release gate: it looks the record up
   and fails, saying what to trigger, when none covers the commit. Nothing reruns. Check it
   yourself first with `node tools/ci/release-gate.mjs v1.0.0-alpha.1`.
6. **Deploy**: build and upload the asset and Pages sites, then `bun run deploy`
   ([deploy-cloudflare.md](deploy-cloudflare.md), steps 5, 6 and 8). `bun run deploy` and
   `bun run deploy:app` run the same gate first (`node tools/ci/release-gate.mjs`, with the
   commit's tag) and stop when it fails.
7. **Desktop release**: `desktop-release.yml` (started by the tag) builds the Linux and
   Windows packages once, smoke-tests them and attaches them to the GitHub Release, then
   `latest.json` and the apt repository; upload that to `apt.gladoffice.com`
   ([deploy-cloudflare.md](deploy-cloudflare.md), step 9).
8. **After the release**: the deploy smoke test (`node tools/smoke-deploy.mjs`,
   [spec/quality.md](spec/quality.md) › Release process), the after-launch checks
   ([deploy-cloudflare.md](deploy-cloudflare.md), step 10), then close the issues the
   release fixed and any "Release suite … failing" issue left open.

## What keeps a record valid

`tools/ci/release-gate.config.json` decides, and `tools/ci/tests/release-gate.test.mjs`
tests it. A changed file is a **product file**, which needs a new suite run, when it is:

- in `apps/`, `packages/`, `e2e/`, `tools/`, `fixtures/`, `skills/` or `.github/` and not
  Markdown: code, styles, config, templates, translations, library data, pictures, fonts,
  fixtures and tests all count;
- the shipped Markdown of `packages/stylepick/ai/` and `skills/`;
- at the root, a config file (`.json`, `.lock`, `.ts`, `.js`, `.mjs`, `.toml`, `.yml`, and
  `.nvmrc`): `package.json`, `bun.lock`, `wrangler*.toml` and the like.

Everything else never invalidates a record: `docs/`, `TODO.md`, `README.md`, `AGENTS.md`,
other Markdown, `.status/` and notes. A product file in the sites' own paths
(`apps/styles-site/`, `e2e/styles-site/`, `wrangler.styles.toml`,
`wrangler.knowledge.toml`) is a **site file**: when every product change since the full or
lite record is one, a green Release suite (sites) on a later commit covers it. Any other
product change needs full or lite again.

The gate prints which run and commit it accepted and what changed since, or what to
trigger.

## Owner's skip (emergencies only)

The skip is an input of the release, never text in a commit (a commit or a merge can quote
any marker): on GitHub, run the desktop release on the tag by hand with the input
`skip-release-suite` (`gh workflow run desktop-release.yml --ref <tag> -f
skip-release-suite=true`; a tag push alone never skips); for the local deploy,
`RELEASE_GATE_OWNER_SKIP=1 bun run deploy`. The gate then passes without a release-suite
record; the push tier is still checked. Only the owner uses it, for an emergency fix that
cannot wait for a suite. The gate prints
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
- **Lighthouse LCP check** (owner, 2026-11-26; before every formal release): on the final
  production build, on an idle machine (no build, test or benchmark running), Lighthouse with
  the mobile and desktop presets, three runs each (`node tools/lighthouse-pages.mjs <preview
url> --runs 3`), on Home and each editor's new-document route. Record LCP, TBT, CLS and the
  score in [perf.md](perf.md). Target: LCP ≤ 2.5 s on mobile for every page; a page over it
  is listed with its cause. Repeat once on the real hosting after the first deploy. The
  last measurement (2026-10-25/26, mobile LCP about 2.1–2.3 s) is in
  [spec/quality.md](spec/quality.md) › Release checks.
- **Screen-reader spot checks** (owner, before every formal release, while the full suite
  runs): the five checks in [spec/quality.md](spec/quality.md) › Release checks › Screen
  readers (Home, opening Docs, the Docs ribbon, Settings, Save As), with VoiceOver and Safari
  on macOS and NVDA with Firefox or Chrome on Windows, in English and one other language.
- The rest of [spec/quality.md](spec/quality.md) › Release checks: a real AI provider with
  each key, saving in place in Chrome or Edge, installing as a PWA, the desktop bundles on
  each system, and Cloudflare's statistics features off.
