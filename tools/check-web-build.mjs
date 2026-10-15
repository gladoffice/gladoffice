// SPDX-License-Identifier: Apache-2.0
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const banned =
  /(?:^|[/\\])(?:ee|electron|electron-updater|electron-vite)(?:[/\\]|$)|[/\\]src[/\\](?:main|preload)[/\\]|__vite-browser-external|node:/
// editor code: the apps, the Design and Slides editor with its pptx engines, the font
// catalogue, and the editors' large dependencies
const editorCode =
  /apps\/(?:docs|sheets|pdf|code)\/src\/|packages\/(?:docs-core|artboard|fonts|pptx-[\w-]+)\/src\/|node_modules\/(?:react|react-dom|pdfjs-dist|@codemirror|@univerjs)\//

/** quality.md (Budgets): Sheets first-open JavaScript and CSS, the engine WASM excluded. */
export const SHEETS_FIRST_OPEN_BROTLI = 1664 * 1024

const sheetsDeferred =
  /@univerjs\/sheets-formula\/lib\/(?:es|cjs)\/locale\/en-US\.js|apps\/sheets\/src\/renderer\/(?:plan-operations|op-executor|ai\/(?:app-agent|shared-agent|tools|workbook-skill|workbook-readers|workbook-search|formula-audit|aggregate-range))\.tsx?$/

/** Cloudflare Pages, per project (quality.md, Budgets) */
const HOST_FILES = 20_000
const HOST_FILE_BYTES = 25 * 1024 * 1024
// template content: every build serves it as files (docs/spec/architecture.md, Templates)
const templateContent =
  /packages\/templates\/(?:templates\/|assets\/img\/|generated\/|src\/(?:bundled\.ts|catalog-bundled\.ts|catalog\/|search\/))/

/** Errors for a deployed site (`files`: every path and size) over the host's limits. */
export function hostLimitErrors(site, files) {
  const errors = []
  if (files.length > HOST_FILES)
    errors.push(
      `${site} has ${files.length.toLocaleString('en')} files, over ${HOST_FILES.toLocaleString('en')}.`,
    )
  for (const file of files)
    if (file.size > HOST_FILE_BYTES) errors.push(`${site}/${file.path} is over 25 MiB.`)
  return errors
}

function siteFiles(root) {
  const walk = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
    )
  return walk(root).map((path) => ({ path: relative(root, path), size: statSync(path).size }))
}

/** The module graph rules of quality.md (Budgets) for an gladoffice-build.json report. */
export function checkModuleGraph(report) {
  const errors = []
  if (report.initialJavaScriptBrotli > 150 * 1024)
    errors.push(`Initial JS is ${report.initialJavaScriptBrotli} bytes Brotli, over 150 KiB.`)
  if (report.firstOpen?.sheets) {
    for (const file of report.firstOpen.sheets)
      for (const id of report.modules[file] ?? [])
        if (sheetsDeferred.test(id.replaceAll('\\', '/')))
          errors.push(`Deferred module entered Sheets first open: ${id}`)
    const brotli = new Map(report.sizes.map((entry) => [entry.file, entry.brotli]))
    const sheets = report.firstOpen.sheets
      .filter((file) => /\.(?:js|css)$/.test(file))
      .reduce((total, file) => total + (brotli.get(file) ?? 0), 0)
    if (sheets > SHEETS_FIRST_OPEN_BROTLI)
      errors.push(
        `Sheets first open is ${sheets} bytes Brotli, over ${SHEETS_FIRST_OPEN_BROTLI / 1024} KiB.`,
      )
  }
  for (const [chunk, modules] of Object.entries(report.modules)) {
    for (const id of modules) {
      if (banned.test(id)) errors.push(`${chunk} contains forbidden module ${id}`)
      if (templateContent.test(id.replaceAll('\\', '/')))
        errors.push(`${chunk} has template content ${id}; templates are served as files`)
    }
  }
  for (const initial of report.initialJavaScript) {
    for (const id of report.modules[initial.file] ?? [])
      if (editorCode.test(id.replaceAll('\\', '/')))
        errors.push(`Editor dependency entered the initial shell: ${id}`)
  }
  return errors
}

/**
 * editor-preload.json (architecture.md, Build and hosting): every file exists, its recorded
 * size is the file's (the shell's download progress counts against it), and an editor's
 * opening files are among its prefetched ones. `sizeOf` gives a file's size, or undefined.
 */
export function preloadErrors(preload, sizeOf) {
  const errors = []
  for (const [kind, files] of Object.entries(preload.editors))
    for (const file of files) {
      const size = sizeOf(file)
      if (size === undefined) errors.push(`Preload for ${kind} names missing ${file}`)
      else if (preload.sizes?.[file] !== size)
        errors.push(`${file} is ${size} bytes, recorded as ${preload.sizes?.[file]}`)
    }
  for (const [kind, files] of Object.entries(preload.opening ?? {}))
    for (const file of files)
      if (!preload.editors[kind]?.includes(file))
        errors.push(`The opening of ${kind} names ${file}, which its prefetch does not list`)
  return errors
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const dist = resolve(root, process.argv[2] ?? 'dist')
  const report = JSON.parse(readFileSync(resolve(dist, 'gladoffice-build.json'), 'utf8'))
  const errors = checkModuleGraph(report)
  for (const kind of ['docs', 'sheets', 'slides', 'pdf', 'design', 'code']) {
    if (!report.editors[kind]?.some((file) => file.endsWith('.js')))
      errors.push(`No lazy bundle recorded for ${kind}`)
    if (!report.firstOpen?.[kind]?.some((file) => file.endsWith('.js')))
      errors.push(`No first-open list recorded for ${kind}`)
  }
  // The design island imports its editor lazily; offline use needs it prefetched too.
  if (
    !report.editors.design?.some((file) =>
      (report.modules[file] ?? []).some((id) => id.includes('packages/artboard/src/mount.ts')),
    )
  )
    errors.push('The design editor itself is not in the design prefetch list')
  for (const file of ['index.html', 'editor.html', 'sw.js', 'editor-preload.json', '_headers'])
    if (!existsSync(resolve(dist, file))) errors.push(`Missing static output ${file}`)
  // Every speculative or precached path must exist: a dangling preload entry is a
  // wasted 404, and one in the shell precache makes cache.addAll() reject install.
  const preload = JSON.parse(readFileSync(resolve(dist, 'editor-preload.json'), 'utf8'))
  errors.push(
    ...preloadErrors(preload, (file) => {
      const path = resolve(dist, file)
      return existsSync(path) ? statSync(path).size : undefined
    }),
  )
  for (const kind of Object.keys(preload.editors))
    if (!preload.opening?.[kind]?.length) errors.push(`No opening list recorded for ${kind}`)
  const worker = readFileSync(resolve(dist, 'sw.js'), 'utf8')
  const shellList = /const SHELL = (\[[^\]]*\])/.exec(worker)
  if (!shellList) errors.push('Service worker shell precache list not found')
  else
    for (const file of JSON.parse(shellList[1]))
      if (!existsSync(resolve(dist, file))) errors.push(`Shell precache names missing ${file}`)
  for (const requirement of [
    'request.method',
    'url.origin',
    'url.search',
    "headers.has('authorization')",
    'ALLOWED.has',
  ])
    if (!worker.includes(requirement))
      errors.push(`Service worker cache allowlist guard missing: ${requirement}`)
  errors.push(...hostLimitErrors('dist', siteFiles(dist)))
  if (report.templateSite) {
    const site = resolve(dist, '..', 'dist-tmpl')
    if (!existsSync(resolve(site, '_headers')))
      errors.push('Missing template site dist-tmpl/_headers')
    else errors.push(...hostLimitErrors('dist-tmpl', siteFiles(site)))
  } else if (!existsSync(resolve(dist, 'templates', 'img')))
    errors.push('Missing the template files in dist/templates/')
  const templateRoot = report.templateSite
    ? resolve(dist, '..', 'dist-tmpl')
    : resolve(dist, 'templates')
  const summary = JSON.parse(
    readFileSync(resolve(root, 'packages/templates/src/index.json'), 'utf8'),
  )
  for (const category of new Set(summary.map((m) => m.category)))
    for (const folder of ['catalog', 'search'])
      if (!existsSync(resolve(templateRoot, folder, `${category}.json`)))
        errors.push(`Missing template ${folder}/${category}.json`)
  if (!worker.includes("'gladoffice-templates'"))
    errors.push('Service worker has no template cache')
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  } else
    console.log(
      `Browser graph clean; ${(report.initialJavaScriptBrotli / 1024).toFixed(1)} KiB Brotli initial JavaScript; every editor lazy; static output complete.`,
    )
}
