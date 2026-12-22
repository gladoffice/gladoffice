#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The guard before every deploy of gladoffice.com's four static-assets Workers (`bun run
 * deploy`, `bun run deploy:<site>`; docs/deploy-cloudflare.md, step 8): refuses
 *   - the app's `dist/` without its build record, one marked sparse (docs/spec/architecture.md,
 *     Sparse worktrees), one built without Smart Denoise's model and one that fails
 *     `check-web-build`;
 *   - a style site's `dist-styles/`, a Help site's `dist-help/` or the developer docs'
 *     `dist-docs/` that is missing, (the style and Help sites) built for local review only
 *     (`--local-assets`), or (the style site) still holding its thumbnails or previews;
 *   - any folder not built from the commit checked out (HEAD, which the release gate approved)
 *     on a tree without changes (tools/build-source.mjs);
 *   - any folder over its Worker's 99,000 files or the `_headers` limits, or holding a file at
 *     an address another Worker's route answers (apps/web/config/site-workers.ts).
 *   node tools/check-deploy.mjs [app] [styles] [help] [docs]   (all four when none is named)
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { misroutedFiles, readSiteWorkers } from '../apps/web/config/site-workers.ts'
import { headCommit } from './build-source.mjs'
import { siteFiles, workerSiteErrors } from './check-web-build.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** runs the build check on `dist` with `--deploy` (every pinned pack is there); true when it passes */
function checkWebBuild(dist) {
  const script = join(ROOT, 'tools/check-web-build.mjs')
  const result = spawnSync(process.execPath, [script, dist, '--deploy'], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  return result.status === 0
}

/** Why `dir`'s build record does not say it was built from `head` on a clean tree, or null. */
export function sourceRefusal(dir, head) {
  const record = join(dir, 'gladoffice-build.json')
  if (!existsSync(record)) return `${record} is missing: build with bun run build:site first`
  const { commit, clean } = JSON.parse(readFileSync(record, 'utf8'))
  if (!head) return 'this is no git checkout, so its folders cannot be matched to the gated commit'
  if (commit !== head)
    return `${dir} was built from ${commit ? `commit ${commit}` : 'an unknown commit'}, not from HEAD (${head}): build again with bun run build:site`
  if (clean !== true)
    return `${dir} was built from a tree with uncommitted or untracked files, or with other template or music data than packs.json pins (bun run assets:status): commit or remove them, then build again with bun run build:site`
  return null
}

/** Why the app's `dist` must not be deployed, or null; `check(dist)` is the build check. */
export function deployRefusal(dist, check = checkWebBuild) {
  const record = join(dist, 'gladoffice-build.json')
  if (!existsSync(record)) return `${record} is missing: build with bun run build:site first`
  const report = JSON.parse(readFileSync(record, 'utf8'))
  if (report.sparse === true)
    return 'dist/ is a sparse build (GLADOFFICE_SPARSE_BUILD=1, without the template pictures): build again in a full checkout'
  // an Alpha feature whose model comes from a pack: the build only warns without it, the
  // release must not ship without it (docs/spec/image-editor.md, Smart Denoise)
  if (report.denoise !== true)
    return 'dist/ was built without Smart Denoise (the denoise pack is missing, or GLADOFFICE_MODELS_URL was set for an app build: bun run assets:fetch, then build again without it)'
  if (!check(dist)) return 'dist/ fails node tools/check-web-build.mjs (above)'
  return null
}

/** Why the style site's `dir` (`dist-styles/`) must not be deployed, or null. */
export function styleSiteRefusal(dir) {
  if (!existsSync(join(dir, 'styles')) || !existsSync(join(dir, '_headers')))
    return `${dir} has no style site: build it with bun run build:site first`
  if (['_img', '_font'].some((name) => existsSync(join(dir, 'styles', name))))
    return 'dist-styles/ was built with --local-assets, for local review only: build it again'
  // thumbnails and previews belong on their own sites (docs/spec/styles-site.md, File count)
  for (const [folder, variable] of [
    ['thumb', 'GLADOFFICE_STYLES_THUMBS_URL'],
    ['preview', 'GLADOFFICE_STYLES_PREVIEWS_URL'],
  ])
    if (existsSync(join(dir, 'styles', folder)))
      return `dist-styles/ holds styles/${folder}/, which belongs on its own site: build it again with ${variable} set`
  return null
}

/** Why the Help site's `dir` (`dist-help/`) must not be deployed, or null. */
export function helpSiteRefusal(dir) {
  if (!existsSync(join(dir, 'help.html')) || !existsSync(join(dir, '_headers')))
    return `${dir} has no Help site: build it with bun run build:site first`
  if (existsSync(join(dir, 'help', '_assets', '_font')))
    return 'dist-help/ was built with --local-assets, for local review only: build it again'
  return null
}

/** Why the developer docs' `dir` (`dist-docs/`) must not be deployed, or null. */
export function docsSiteRefusal(dir) {
  if (!existsSync(join(dir, 'docs.html')) || !existsSync(join(dir, '_headers')))
    return `${dir} has no developer docs: build them with bun run build:site first`
  return null
}

const SECTION_REFUSALS = { styles: styleSiteRefusal, help: helpSiteRefusal, docs: docsSiteRefusal }

/**
 * Why the folder of `worker` (one of `workers`, in `root`) must not be deployed, or null;
 * `head` is the commit checked out.
 */
export function workerRefusal(
  worker,
  workers,
  root = ROOT,
  check = checkWebBuild,
  head = headCommit(root),
) {
  const dir = resolve(root, worker.directory)
  if (worker.site === 'app') return sourceRefusal(dir, head) ?? deployRefusal(dir, check)
  const refusal = SECTION_REFUSALS[worker.site](dir) ?? sourceRefusal(dir, head)
  if (refusal) return refusal
  const errors = workerSiteErrors(
    worker.directory,
    siteFiles(dir),
    readFileSync(join(dir, '_headers'), 'utf8'),
    [],
    (paths) => misroutedFiles(worker, paths, workers),
  )
  return errors.length ? errors.join(' ') : null
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const workers = readSiteWorkers(ROOT)
  const named = process.argv.slice(2)
  for (const name of named)
    if (!workers.some((worker) => worker.site === name))
      throw new Error(`unknown site ${name}: app, styles, help or docs`)
  const head = headCommit(ROOT)
  for (const worker of workers.filter((w) => !named.length || named.includes(w.site))) {
    const refusal = workerRefusal(worker, workers, ROOT, checkWebBuild, head)
    if (refusal) {
      console.error(`Not deploying ${worker.site} (${worker.config}): ${refusal}.`)
      process.exitCode = 1
    } else console.log(`${worker.directory}/ passed the deploy checks (${worker.config}).`)
  }
}
