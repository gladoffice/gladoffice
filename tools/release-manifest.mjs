#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The release's file manifest (docs/RELEASE.md, The web build's manifest and provenance):
 * the SHA-256 of every file of every deployed folder, one line each (`<sha256>  <folder>/<path>`,
 * sorted by bytes, as `sha256sum` reads it), and a check of a live site or a local copy
 * against it. Node's standard library only, and no import of the repository: the tool runs
 * alone from a copy of this file.
 *
 *   node tools/release-manifest.mjs [--root DIR] [--out FILE] [FOLDER ...]
 *       Write the manifest of the deployed folders under DIR (the repository root) to FILE
 *       (standard output). No folder named means all of SITES, and each must exist.
 *   node tools/release-manifest.mjs --check <url-or-dir> ... [--manifest FILE] [--folder NAME ...]
 *                                   [--concurrency N] [--sample N]
 *       Compare each target with the manifest (default gladoffice-web-manifest.txt). A
 *       directory holds the manifest's folders by name; an address is a site of SITES. With
 *       --folder the target serves that folder's files at its root instead. --sample N
 *       checks about N files spread over the sorted list. A site that sends NEL or Report-To
 *       is a problem too. Prints one line per problem and a summary; exits 1 on any problem.
 *   node tools/release-manifest.mjs --carry-over PREVIOUS_MANIFEST --folder NAME [--under PATH] [--from URL|DIR] [--root DIR]
 *       Fetch the files of folder NAME that the previous release's manifest lists and the
 *       folder under DIR (the repository root) lacks, from the live site (URL, default the
 *       folder's site of SITES), check each against that manifest's hash and write it into
 *       the folder, so a deploy of the folder keeps them. All or none; exits 1 on a page that
 *       differs or cannot be read. --under PATH takes only the files under that path of the
 *       folder; --from DIR reads them from a copy on disk (DIR/NAME/…), which must hold them all.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/** the release asset's name (no version: `releases/latest/download/<name>`) */
export const MANIFEST_NAME = 'gladoffice-web-manifest.txt'

/**
 * The deployed folders and the address that serves each (docs/deploy-cloudflare.md, steps 5, 6
 * and 8; the table is compared with the runbook and the Workers' wrangler files by
 * tools/tests/release-manifest.test.mjs). The four Workers answer on one address.
 */
export const SITES = Object.freeze({
  dist: 'https://gladoffice.com/',
  'dist-styles': 'https://gladoffice.com/',
  'dist-help': 'https://gladoffice.com/',
  'dist-docs': 'https://gladoffice.com/',
  'dist-tmpl': 'https://tmpl0.gladoffice.com/',
  'dist-img': 'https://img0.gladoffice.com/',
  'dist-img1': 'https://img1.gladoffice.com/',
  'dist-img2': 'https://img2.gladoffice.com/',
  'dist-img3': 'https://img3.gladoffice.com/',
  'dist-font': 'https://font0.gladoffice.com/',
  'dist-font1': 'https://font1.gladoffice.com/',
  'dist-styles-thumb': 'https://thumb0.gladoffice.com/',
  'dist-styles-preview': 'https://preview0.gladoffice.com/',
  'dist-usercontent': 'https://usercontent.gladoffice.com/',
})
export const DEPLOYED_FOLDERS = Object.keys(SITES)

/**
 * The folders of gladoffice.com that a Worker of their own serves, and its section. Such a
 * Worker answers only `sitemap-<section>-*` and `[/<lang>]/<section>[/…]` (its wrangler file);
 * any other path reaches the app's Worker, so `help.html` must be read at `/help`, where
 * `html_handling` "auto-trailing-slash" serves it, and the folder's `404.html` through a
 * missing path of the section (compared with the wrangler files by the test).
 */
export const SECTIONS = Object.freeze({
  'dist-styles': 'styles',
  'dist-help': 'help',
  'dist-docs': 'docs',
})
/** a path under a section that no build writes, so its Worker answers its not-found page */
const NOT_BUILT = 'gladoffice-release-manifest-check-not-a-page'

/** the files a host reads as configuration and never serves (at the root of a folder) */
const NOT_SERVED = new Set(['_headers', '_redirects'])
/** a folder's list of each page's own `_headers` lines, named by its content (apps/web/config/usercontent.ts) */
const PAGE_HEADERS = /^page-headers\.[0-9a-z]+\.json$/i
/**
 * Network Error Logging: a browser that gets these sends reports to Cloudflare, a third-party
 * request (docs/spec/architecture.md, Build and hosting; decision 2026-12-21). Cloudflare
 * Pages adds them unless the site's `_headers` detaches them (apps/web/config/static-headers.ts).
 */
const ERROR_REPORT_HEADERS = ['nel', 'report-to']
/** the problem lines printed for one target before "and N more" */
const PROBLEM_LINES = 50
const RETRIES = 2

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))
const plural = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`
/** what a caught value says: a system or network error's code, else its message */
const why = (error) => {
  const e = /** @type {any} */ (error)
  return e?.cause?.code ?? e?.code ?? e?.message ?? String(error)
}
const isAddress = (target) => /^https?:\/\//i.test(target)
const stat = (path) => {
  try {
    return statSync(path)
  } catch {
    return undefined
  }
}
const isDirectory = (path) => stat(path)?.isDirectory() ?? false
const isFile = (path) => stat(path)?.isFile() ?? false

/** every regular file under `dir`, as paths with `/` relative to it; refuses links and other kinds */
function walk(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${prefix}${entry.name}`
    if (entry.isDirectory()) return walk(join(dir, entry.name), `${path}/`)
    if (entry.isFile()) return [path]
    throw new Error(
      `${join(dir, entry.name)} is ${entry.isSymbolicLink() ? 'a symbolic link' : 'not a regular file'}`,
    )
  })
}

/** run `task` on every item, `limit` at a time, and give the results in order */
async function inParallel(items, limit, task) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await task(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/**
 * The manifest entries `{ hash, path }` of the deployed `folders` under `root`, sorted by path.
 * Every folder must exist, so a release cannot lose one unnoticed.
 */
export async function manifestOf(root, folders = DEPLOYED_FOLDERS, { concurrency = 8 } = {}) {
  const missing = folders.filter((folder) => !isDirectory(join(root, folder)))
  if (missing.length)
    throw new Error(
      `no folder ${missing.join(', ')} in ${root}: build with the production addresses ` +
        '(docs/deploy-cloudflare.md, step 5), or name the folders to list',
    )
  const paths = folders.flatMap((folder) => walk(join(root, folder), `${folder}/`))
  for (const path of paths)
    if (/[\r\n]/.test(path))
      throw new Error(`a line break in the file name ${JSON.stringify(path)}`)
  const entries = await inParallel(paths, concurrency, async (path) => ({
    hash: sha256(await readFile(join(root, path))),
    path,
  }))
  return entries.sort((a, b) => byBytes(a.path, b.path))
}

/** The manifest text of `entries`: `<sha256>  <path>` lines, sorted by path, ending in a line break. */
export function formatManifest(entries) {
  return [...entries]
    .sort((a, b) => byBytes(a.path, b.path))
    .map((entry) => `${entry.hash}  ${entry.path}\n`)
    .join('')
}

/** The entries of a manifest text; throws on a line that is not `<sha256>  <folder>/<path>`, on a path out of order or twice. */
export function parseManifest(text) {
  if (text === '') throw new Error('the manifest lists no files')
  if (!text.endsWith('\n')) throw new Error('the manifest does not end with a line break')
  const entries = text
    .slice(0, -1)
    .split('\n')
    .map((line, i) => {
      const match = /^([0-9a-f]{64}) {2}([^/]+\/.+)$/.exec(line)
      if (!match || /(^|\/)\.\.?(\/|$)/.test(match[2]))
        throw new Error(`line ${i + 1} is not "<sha256>  <folder>/<path>"`)
      return { hash: match[1], path: match[2] }
    })
  entries.forEach((entry, i) => {
    if (i && byBytes(entries[i - 1].path, entry.path) >= 0)
      throw new Error(`line ${i + 1} is a duplicate or not in sorted order: ${entry.path}`)
  })
  return entries
}

const folderOf = (path) => path.slice(0, path.indexOf('/'))
const restOf = (path) => path.slice(path.indexOf('/') + 1)

/**
 * the hash of the body at `url` (and the body when `keep`), or why not: a 404 is `missing`,
 * unless `notFoundPage` (the body of a 404 is then what is checked); a server error or a
 * dropped connection is tried again
 */
async function readSite(fetchSite, url, retryDelayMs, keep = false, notFoundPage = false) {
  for (let attempt = 0; ; attempt++) {
    let detail
    let again = true
    try {
      const response = await fetchSite(url, {
        redirect: 'follow',
        headers: { 'user-agent': 'gladoffice-release-manifest' },
      })
      if (notFoundPage ? response.status === 404 : response.ok) {
        const hash = createHash('sha256')
        const chunks = []
        for await (const chunk of response.body ?? []) {
          hash.update(chunk)
          if (keep) chunks.push(chunk)
        }
        const reports = ERROR_REPORT_HEADERS.filter((name) => response.headers.has(name))
        return {
          state: 'ok',
          hash: hash.digest('hex'),
          body: Buffer.concat(chunks),
          reports,
          headers: response.headers,
          url: response.url,
        }
      }
      await response.body?.cancel()
      if (notFoundPage && response.ok)
        return { state: 'error', detail: `HTTP ${response.status}, not the not-found page` }
      if (response.status === 404) return { state: 'missing' }
      detail = `HTTP ${response.status}`
      again = response.status >= 500 || response.status === 429
    } catch (error) {
      detail = why(error)
    }
    if (!again || attempt >= RETRIES) return { state: 'error', detail }
    await sleep(retryDelayMs * (attempt + 1))
  }
}

/** an address as a site's base: without its query or fragment, with a closing slash */
function siteBase(address) {
  const base = new URL(address)
  base.search = base.hash = ''
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  return base
}

/** where a manifest entry is served under `base`: the path inside its folder, every segment escaped */
const siteUrl = (base, entry) => new URL(escapePath(restOf(entry.path)), base).href
const escapePath = (path) => path.split('/').map(encodeURIComponent).join('/')

/**
 * Where an entry is read on a site: `{ url }`, `{ url, notFoundPage: true }` for a section's
 * not-found page, or `{ outside }` for a section file that no route of its Worker answers.
 */
function placeOnSite(base, entry) {
  const section = SECTIONS[folderOf(entry.path)]
  if (!section) return { url: siteUrl(base, entry) }
  const path = restOf(entry.path)
  if (path === '404.html')
    return { url: new URL(`${section}/${NOT_BUILT}`, base).href, notFoundPage: true }
  const served = path.endsWith('index.html')
    ? path.slice(0, -'index.html'.length)
    : path.replace(/\.html$/, '')
  const routed =
    path.startsWith(`sitemap-${section}-`) ||
    new RegExp(`^(?:[a-z]{2}(?:-[A-Z]{2})?/)?${section}(?:/|$)`).test(served)
  if (!routed) return { outside: `no route of the ${section} Worker answers /${served}` }
  return { url: new URL(escapePath(served), base).href }
}

/** the hash of a local file and its body (or why not) */
async function readLocal(path) {
  try {
    const body = await readFile(path)
    return { state: 'ok', hash: sha256(body), body }
  } catch (error) {
    return why(error) === 'ENOENT' ? { state: 'missing' } : { state: 'error', detail: why(error) }
  }
}

/**
 * Compare the manifest `entries` with `target`, an address (a site of SITES, or the one that
 * serves the `folders` named) or a directory (the manifest's folders by name, or the
 * `folders` named, whose files it holds at its root). Options: `folders`, `concurrency`
 * (16), `sample` (about N files, evenly), `fetch` (global fetch), `retryDelayMs` (500).
 * Gives `{ target, folders, notChecked, checked, skipped, problems }`; a problem is
 * `{ kind: 'differs' | 'missing' | 'extra' | 'error' | 'headers' | 'reports', path, detail? }`.
 * On a site each content page must end, redirects followed, with its own headers (the folder's
 * `page-headers.<hash>.json`): a page with the wrong policy is the right file, and still no
 * browser shows it in its frame. Throws when the target
 * cannot be read as a site or a directory at all.
 */
export async function checkManifest(entries, target, options = {}) {
  const {
    folders: named,
    concurrency = 16,
    sample,
    fetch: fetchSite = fetch,
    retryDelayMs = 500,
  } = options
  const inManifest = [...new Set(entries.map((entry) => folderOf(entry.path)))]
  for (const folder of named ?? [])
    if (!inManifest.includes(folder)) throw new Error(`the manifest has no folder ${folder}`)

  let folders
  let notChecked = []
  let where // the place of an entry in the target: a place on a site or a path
  if (isAddress(target)) {
    const base = siteBase(target)
    folders =
      named ??
      inManifest.filter(
        (folder) => Object.hasOwn(SITES, folder) && new URL(SITES[folder]).href === base.href,
      )
    if (!folders.length)
      throw new Error(
        `${base.href} is not a site of the manifest: name the folders it serves with --folder NAME`,
      )
    where = (entry) => placeOnSite(base, entry)
  } else {
    if (!isDirectory(target))
      throw new Error(`${target} is neither a directory nor an http(s) address`)
    folders = named ?? inManifest.filter((folder) => isDirectory(join(target, folder)))
    notChecked = named ? [] : inManifest.filter((folder) => !folders.includes(folder))
    if (!folders.length) throw new Error(`none of the folders of the manifest is in ${target}`)
    where = (entry) => join(target, named ? restOf(entry.path) : entry.path)
  }
  folders.sort(byBytes)

  const inSites = entries.filter((entry) => folders.includes(folderOf(entry.path)))
  // a section's root build record is for the deploy guard only: no route of its Worker reaches
  // it (tools/build-source.mjs)
  const served = (entry) =>
    !isAddress(target) ||
    !(
      NOT_SERVED.has(restOf(entry.path)) ||
      (SECTIONS[folderOf(entry.path)] && restOf(entry.path) === 'gladoffice-build.json')
    )
  const wanted = inSites.filter(served)
  const step = sample ? Math.ceil(wanted.length / sample) : 1
  const isPageHeaders = (entry) => isAddress(target) && PAGE_HEADERS.test(restOf(entry.path))
  // the few files of a site with such a list are all read: a sample could miss the page that broke
  const always = new Set(wanted.filter(isPageHeaders).map((entry) => folderOf(entry.path)))
  const chosen = wanted.filter((entry, i) => i % step === 0 || always.has(folderOf(entry.path)))

  const answers = await inParallel(chosen, concurrency, async (entry) => {
    if (!isAddress(target)) return readLocal(where(entry))
    const place = /** @type {ReturnType<typeof placeOnSite>} */ (where(entry))
    if (place.outside) return { state: 'error', detail: place.outside }
    return readSite(fetchSite, place.url, retryDelayMs, isPageHeaders(entry), place.notFoundPage)
  })
  const problems = []
  chosen.forEach((entry, i) => {
    const answer = answers[i]
    if (answer.state === 'missing') problems.push({ kind: 'missing', path: entry.path })
    else if (answer.state === 'error')
      problems.push({ kind: 'error', path: entry.path, detail: answer.detail })
    else if (answer.hash !== entry.hash)
      problems.push({
        kind: 'differs',
        path: entry.path,
        detail: `expected ${entry.hash.slice(0, 12)}, got ${answer.hash.slice(0, 12)}`,
      })
  })

  chosen.forEach((list, i) => {
    if (!isPageHeaders(list) || answers[i].hash !== list.hash) return
    const pages = JSON.parse(answers[i].body.toString('utf8'))
    chosen.forEach((entry, j) => {
      const { state, headers, url } = answers[j]
      if (state !== 'ok' || folderOf(entry.path) !== folderOf(list.path)) return
      const wrong = (pages[restOf(entry.path)] ?? [])
        .filter((line) => !line.startsWith('!'))
        .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()])
        .filter(([name, value]) => headers.get(name) !== value)
        .map(([name]) => `${name}: ${headers.get(name) ?? '(none)'}`)
      if (wrong.length)
        problems.push({
          kind: 'headers',
          path: entry.path,
          detail: `${url} answered without the page's own ${wrong.join(' | ')}`,
        })
    })
  })

  // one line for the site, not one per file: every file of a Pages site gets the same headers
  const reporting = chosen.filter((_, i) => answers[i].reports?.length)
  if (reporting.length) {
    const names = new Set(answers.flatMap((answer) => answer.reports ?? []))
    problems.push({
      kind: 'reports',
      path: reporting[0].path,
      detail: `${plural(reporting.length, 'file')} sent ${[...names].join(' and ')}, which make browsers send error reports to Cloudflare`,
    })
  }

  // a directory can be listed: a file the manifest does not have is a file that was not built
  if (!isAddress(target) && !sample) {
    const known = new Set(inSites.map((entry) => where(entry)))
    const roots = named ? [''] : folders.map((folder) => `${folder}/`)
    for (const prefix of roots)
      for (const path of walk(join(target, prefix), prefix))
        if (!known.has(join(target, path))) problems.push({ kind: 'extra', path })
  }
  return {
    target,
    folders,
    notChecked,
    checked: chosen.length,
    skipped: inSites.length - wanted.length,
    problems,
  }
}

/**
 * Keep the files of `folder` that `previous` (the entries of the previous release's manifest)
 * lists and the folder under `root` lacks: fetch each from the live site (`options.from`, the
 * folder's site of SITES), check it against that manifest's hash and write it into the
 * folder, so that a deploy that replaces the whole site (a Pages upload) keeps them
 * (docs/deploy-cloudflare.md, step 6). A file the host never serves (`_headers`) or the new
 * build writes is left alone; one that is not on the site is reported in `absent`; a file
 * that differs from its hash or cannot be read throws, and then nothing is written. Options:
 * `from`, `under` (only the files under this path of the folder), `concurrency` (16), `fetch`,
 * `retryDelayMs` (500). With a directory as `from` (an unpacked archive of that release) a file
 * it lacks throws too: the archive is not that release's. Gives `{ carried, absent, clashes }`;
 * a clash is a file both builds have under one name with other content, where the new one stays.
 */
export async function carryOver(previous, folder, root, options = {}) {
  const { concurrency = 16, fetch: fetchSite = fetch, retryDelayMs = 500 } = options
  const from = options.from ?? SITES[folder]
  if (!from) throw new Error(`${folder} has no site to fetch from: name one with --from`)
  const base = isAddress(from) ? siteBase(from) : undefined
  const listed = previous.filter(
    (entry) =>
      entry.path.startsWith(`${folder}/${options.under ?? ''}`) &&
      !NOT_SERVED.has(restOf(entry.path)),
  )
  const wanted = listed.filter((entry) => !isFile(join(root, entry.path)))
  const clashes = []
  for (const { path, hash } of options.under ? listed : [])
    if (isFile(join(root, path)) && sha256(await readFile(join(root, path))) !== hash)
      clashes.push(path)
  const answers = await inParallel(wanted, concurrency, (entry) =>
    base
      ? readSite(fetchSite, siteUrl(base, entry), retryDelayMs, true)
      : readLocal(join(from, entry.path)),
  )
  const kept = []
  const absent = []
  wanted.forEach((entry, i) => {
    const answer = answers[i]
    if (answer.state === 'missing' && !base) throw new Error(`${entry.path} is not in ${from}`)
    else if (answer.state === 'missing') absent.push(entry.path)
    else if (answer.state === 'error') throw new Error(`${entry.path}: ${answer.detail}`)
    else if (answer.hash !== entry.hash)
      throw new Error(
        `${base ? siteUrl(base, entry) : join(from, entry.path)} is not the file the previous manifest lists`,
      )
    else kept.push({ path: entry.path, body: answer.body })
  })
  const rules = kept.length ? await pageRules(previous, folder, root, kept) : {}
  const added = kept.flatMap(({ path }) => {
    const lines = rules[restOf(path)]
    // the page's address, and the one Cloudflare Pages redirects it to, whose rules the frame gets
    const addresses = lines ? [restOf(path), restOf(path).replace(/\.html$/, '')] : []
    return addresses.flatMap((address) => [`/${address}`, ...lines.map((line) => `  ${line}`)])
  })
  for (const { path, body } of kept) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), body)
  }
  if (added.length) {
    const headers = join(root, folder, '_headers')
    const text = isFile(headers) ? await readFile(headers, 'utf8') : ''
    writeFileSync(
      headers,
      `${text}${text && !text.endsWith('\n') ? '\n' : ''}${added.join('\n')}\n`,
    )
  }
  return { carried: kept.map((file) => file.path), absent, clashes }
}

/**
 * The previous release's `_headers` lines of each page of `folder` (its
 * `page-headers.<hash>.json`, `{ "<page>": ["<line>", …] }`): a carried page without its own
 * rule would get only the site-wide policy, which lets nothing frame it or run
 * (docs/deploy-cloudflare.md, step 6). The file is named by its content, so it is carried like
 * a page (`kept`, checked against the previous manifest) and stays on the site beside the new
 * one: a deploy that stops after this folder's upload leaves it there for the retry. The new
 * build writes the same name when the rules did not change. None when that release wrote no
 * such list; one it lists that is gone from the site throws.
 */
async function pageRules(previous, folder, root, kept) {
  const entry = previous.find(
    (e) => folderOf(e.path) === folder && PAGE_HEADERS.test(restOf(e.path)),
  )
  if (!entry) return {}
  const body =
    kept.find((file) => file.path === entry.path)?.body ??
    (isFile(join(root, entry.path)) ? await readFile(join(root, entry.path)) : undefined)
  if (!body || sha256(body) !== entry.hash)
    throw new Error(`${entry.path}, the carried pages' header rules, is not on the site`)
  const rules = JSON.parse(body.toString('utf8'))
  for (const [page, lines] of Object.entries(rules))
    if (
      !Array.isArray(lines) ||
      lines.some((line) => typeof line !== 'string' || /[\r\n]/.test(line))
    )
      throw new Error(`${entry.path}: the rule of ${page} is not a list of lines`)
  return rules
}

const LABEL = {
  differs: 'DIFFERS',
  missing: 'MISSING',
  extra: 'EXTRA',
  error: 'ERROR',
  headers: 'WRONG HEADERS',
  reports: 'ERROR REPORTS',
}

/** the lines that report one target */
export function reportLines(report) {
  const lines = report.problems.slice(0, PROBLEM_LINES).map((problem) => {
    const detail = problem.detail ? ` (${problem.detail})` : ''
    return `${LABEL[problem.kind]} ${problem.path}${detail}`
  })
  if (report.problems.length > PROBLEM_LINES)
    lines.push(`... and ${report.problems.length - PROBLEM_LINES} more`)
  if (report.notChecked.length)
    lines.push(`not checked, not in ${report.target}: ${report.notChecked.join(', ')}`)
  const counts = Object.entries(LABEL)
    .map(([kind, label]) => [
      report.problems.filter((p) => p.kind === kind).length,
      label.toLowerCase(),
    ])
    .filter(([n]) => n)
    .map(([n, label]) => `${n} ${label}`)
  const skipped = report.skipped ? `, ${report.skipped} not served (_headers, _redirects)` : ''
  lines.push(
    `${report.target}: ${plural(report.checked, 'file')} of ${report.folders.join(', ')} checked` +
      (report.problems.length
        ? `, ${plural(report.problems.length, 'problem')} (${counts.join(', ')})`
        : ', all match') +
      skipped,
  )
  return lines
}

const USAGE = `usage: node tools/release-manifest.mjs [--root DIR] [--out FILE] [FOLDER ...]
       node tools/release-manifest.mjs --check <url-or-dir> ... [--manifest FILE] [--folder NAME ...]
                                       [--concurrency N] [--sample N]
       node tools/release-manifest.mjs --carry-over PREVIOUS_MANIFEST --folder NAME [--under PATH] [--from URL|DIR] [--root DIR]
`

/** The command line; gives the exit code (0 ok, 1 a difference or an error). */
export async function main(argv, io = { out: process.stdout, err: process.stderr }) {
  let args
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        check: { type: 'boolean' },
        'carry-over': { type: 'string' },
        from: { type: 'string' },
        under: { type: 'string' },
        manifest: { type: 'string' },
        folder: { type: 'string', multiple: true },
        concurrency: { type: 'string' },
        sample: { type: 'string' },
        root: { type: 'string' },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
    if (args.values.help) {
      io.out.write(USAGE)
      return 0
    }
    const number = (name) => {
      const value = args.values[name]
      if (value === undefined) return undefined
      if (!/^[1-9]\d*$/.test(value))
        throw new Error(`--${name} takes a positive number, not ${value}`)
      return Number(value)
    }
    const concurrency = number('concurrency')
    const sample = number('sample')
    const { positionals } = args

    if (args.values['carry-over'] !== undefined) {
      const [folder, ...more] = args.values.folder ?? []
      if (!folder || more.length) throw new Error('--carry-over takes exactly one --folder NAME')
      const previous = parseManifest(await readFile(args.values['carry-over'], 'utf8'))
      const root = resolve(args.values.root ?? ROOT)
      const from = args.values.from ?? SITES[folder]
      const { carried, absent, clashes } = await carryOver(previous, folder, root, {
        from,
        under: args.values.under,
        concurrency,
      })
      for (const path of clashes)
        io.out.write(`OTHER CONTENT ${path} (this build's file stays under that name)\n`)
      for (const path of absent) io.out.write(`NOT ON THE SITE ${path} (not carried over)\n`)
      io.out.write(`carried over ${plural(carried.length, 'file')} of ${folder} from ${from}\n`)
      return 0
    }

    if (args.values.check) {
      if (!positionals.length) throw new Error('--check takes an address or a directory')
      const manifest = parseManifest(await readFile(args.values.manifest ?? MANIFEST_NAME, 'utf8'))
      let failed = false
      for (const target of positionals) {
        const report = await checkManifest(manifest, target, {
          folders: args.values.folder,
          concurrency,
          sample,
        })
        io.out.write(`${reportLines(report).join('\n')}\n`)
        failed ||= report.problems.length > 0
      }
      return failed ? 1 : 0
    }

    const root = resolve(args.values.root ?? ROOT)
    const folders = positionals.length ? positionals : DEPLOYED_FOLDERS
    const entries = await manifestOf(root, folders, { concurrency })
    const text = formatManifest(entries)
    if (args.values.out) writeFileSync(args.values.out, text)
    else io.out.write(text)
    io.err.write(
      `${plural(entries.length, 'file')} in ${plural(folders.length, 'folder')}, manifest sha256 ${sha256(text)}\n`,
    )
    return 0
  } catch (error) {
    io.err.write(`${error instanceof Error ? error.message : error}\n`)
    return 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2))
