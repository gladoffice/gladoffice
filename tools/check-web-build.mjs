// SPDX-License-Identifier: Apache-2.0
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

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
  /packages\/templates\/(?:templates\/|assets\/img\/|generated\/|src\/(?:bundled\.ts|catalog-bundled\.ts|catalog\/|search\/|layout\/|library\/))/

// hosted font files other than the catalogue: every build serves them as files
// (docs/spec/architecture.md, Fonts site)
const hostedFontFile = /packages\/fonts\/hosted\/(?!manifest\.json(?:$|\?))/

/** quality.md (Budgets): stylepick's picker data per language and its entry, gzip */
export const PICKER_BROWSE_GZIP = 80 * 1024
export const PICKER_SEARCH_GZIP = 120 * 1024
export const PICKER_GZIP = 20 * 1024
export const PROMPT_GZIP = 20 * 1024
const promptModule = /packages\/stylepick\/src\/prompt\//
const pickerModule = /packages\/stylepick\/src\/picker\//
// stylepick itself, and the picker dialog with the modules only it uses (loaded on demand)
const stylepickOrPicker =
  /packages\/stylepick\/|packages\/artboard\/src\/stylepicker\/(?:StylePicker|StyleCardView|search|filter|virtual|storage)\b/
/** quality.md (Budgets): stylepick's engine chunk, gzip */
export const ENGINE_GZIP = 40 * 1024
// its data hash is shared with the picker entry, so it may be a chunk of its own
const engineModule = /packages\/stylepick\/src\/engine\/(?!data-hash\.)/
const catalogueIndex = /packages\/templates\/src\/index\.json(?:$|\?)/

/**
 * The style picker's rules (quality.md, Budgets: stylepick picker): the chunk with the picker
 * entry within 20 KB gzip; no stylepick or picker UI in the initial JavaScript or the
 * template catalogue index's chunk.
 */
export function pickerErrors(report) {
  const errors = []
  const gzip = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.gzip]))
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const size = gzip.get(chunk)
    if (ids.some((id) => pickerModule.test(id)) && size !== undefined && size > PICKER_GZIP)
      errors.push(
        `${chunk} (stylepick's picker) is ${size} bytes gzip, over its budget of ${PICKER_GZIP / 1024} KB.`,
      )
    if (ids.some((id) => promptModule.test(id)) && size !== undefined && size > PROMPT_GZIP)
      errors.push(
        `${chunk} (stylepick's prompt) is ${size} bytes gzip, over its budget of ${PROMPT_GZIP / 1024} KB.`,
      )
    const styled = ids.find((id) => stylepickOrPicker.test(id))
    if (styled && initial.has(chunk))
      errors.push(`Style picker code entered the initial shell: ${styled}`)
    if (styled && ids.some((id) => catalogueIndex.test(id)))
      errors.push(`Style picker code entered the template catalogue index's chunk: ${styled}`)
  }
  return errors
}

/** quality.md (Budgets): each file of the picture library's browser index, gzip */
export const PICTURE_INDEX_GZIP = 48 * 1024
const pictureLibraryModule = /packages\/templates\/src\/picture-(?:library|rank)\.ts/

/**
 * The picture library (quality.md, Budgets; editors.md, Library pictures): its module
 * stays out of the initial JavaScript and the template catalogue index's chunk.
 */
export function pictureLibraryErrors(report) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const found = ids.find((id) => pictureLibraryModule.test(id))
    if (!found) continue
    if (initial.has(chunk)) errors.push(`The picture library entered the initial shell: ${found}`)
    if (ids.some((id) => catalogueIndex.test(id)))
      errors.push(`The picture library entered the template catalogue index's chunk: ${found}`)
  }
  return errors
}

/**
 * The picture library's browser index (IMAGES.md §12), `files` as `{ path, gzip }` below
 * the template files' `library/` folder: each within 48 KB gzip; an error without
 * `index.json`.
 */
export function pictureIndexErrors(files) {
  const errors = []
  if (!files.some(({ path }) => path === 'index.json'))
    errors.push('Missing the picture index (library/index.json)')
  for (const { path, gzip } of files)
    if (gzip > PICTURE_INDEX_GZIP)
      errors.push(
        `library/${path} is ${gzip} bytes gzip, over the picture index budget of ${PICTURE_INDEX_GZIP / 1024} KB.`,
      )
  return errors
}

/**
 * The picker's data files (quality.md, Budgets; stylepick.md 7.1), `files` as
 * `{ path, gzip }` below the template files' `stylepick/` folder: each language's
 * `browse-<lang>.json` within 80 KB gzip and `search-<lang>.json` within 120 KB; an error
 * when there are none.
 */
export function pickerDataErrors(files) {
  const errors = []
  const picker = files.filter(({ path }) =>
    /(^|\/)picker\/(browse|search)-[\w-]+\.json$/.test(path),
  )
  if (!picker.some(({ path }) => /browse-en\.json$/.test(path)))
    errors.push("Missing stylepick's picker data (picker/browse-en.json)")
  for (const { path, gzip } of picker) {
    const search = /search-[\w-]+\.json$/.test(path)
    const budget = search ? PICKER_SEARCH_GZIP : PICKER_BROWSE_GZIP
    if (gzip > budget)
      errors.push(
        `stylepick/${path} is ${gzip} bytes gzip, over the picker ${search ? 'search' : 'browse'} budget of ${budget / 1024} KB.`,
      )
  }
  return errors
}

/**
 * stylepick's engine (quality.md, Budgets: the engine chunk): errors when a worker bundles
 * its own copy (the preview worker imports the page's chunk, so the second load is a cache
 * hit), when more than one chunk holds it, or when its chunk is over 40 KB gzip (the entry
 * is code only; the style data is static files); `sizes` for the build's summary.
 */
export function engineChecks(report) {
  const errors = []
  const sizes = []
  const gzip = new Map((report.sizes ?? []).map((entry) => [entry.file, entry]))
  const chunks = Object.entries(report.modules).filter(([, modules]) =>
    modules.some((id) => engineModule.test(id.replaceAll('\\', '/'))),
  )
  for (const [chunk] of chunks) {
    if (chunk.startsWith('worker:')) {
      errors.push(`${chunk} bundles stylepick's engine; the worker must import the page's chunk`)
      continue
    }
    const size = gzip.get(chunk)
    if (!size) continue
    sizes.push(size)
    if (size.gzip > ENGINE_GZIP)
      errors.push(
        `${chunk} (stylepick's engine) is ${(size.gzip / 1024).toFixed(1)} KB gzip, over its budget of ${ENGINE_GZIP / 1024} KB.`,
      )
  }
  if (chunks.filter(([chunk]) => !chunk.startsWith('worker:')).length > 1)
    errors.push(
      `stylepick's engine is in ${chunks.length} chunks: ${chunks.map(([c]) => c).join(', ')}`,
    )
  return { errors, sizes }
}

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

/**
 * The host's limits for `dist` (`files`: every path and size). `ownSites` are its folders
 * that a deploy serves from a site of their own (`templates/`, `templates/img/`, `fonts/`
 * in a build without that site): each is counted as that site, a file for the deepest
 * folder it is in, and `dist` without them as the main site.
 */
export function siteLimitErrors(files, ownSites) {
  const deepestFirst = [...ownSites].sort((a, b) => b.length - a.length)
  const siteOf = (file) => deepestFirst.find((folder) => file.path.startsWith(folder))
  const errors = hostLimitErrors(
    'dist',
    files.filter((file) => !siteOf(file)),
  )
  for (const folder of ownSites)
    errors.push(
      ...hostLimitErrors(
        `dist/${folder.replace(/\/$/, '')}`,
        files
          .filter((file) => siteOf(file) === folder)
          .map((file) => ({ ...file, path: file.path.slice(folder.length) })),
      ),
    )
  return errors
}

/**
 * Pictures in `site` (`files`: its paths) when picture sites serve them
 * (docs/spec/architecture.md, Pictures site): anything in its `folder` (`img/` of the
 * template site, `templates/img/` of the main site).
 */
export function picturesInSiteErrors(site, files, folder) {
  return files
    .filter(({ path }) => path.startsWith(folder))
    .map(({ path }) => `${site}/${path}: pictures belong on the picture site`)
}

/**
 * Hosted font files in a main site that has a font site: its `fonts/` folder, or a file
 * named after a hosted one (`hosted`: their names), with or without the bundler's hash.
 */
export function fontsInSiteErrors(files, hosted) {
  const errors = []
  for (const { path } of files) {
    const name = path.split('/').pop()
    const unhashed = name.replace(/^([a-f0-9]{16})-[\w-]+(\.woff2)$/, '$1$2')
    if (path.startsWith('fonts/')) errors.push(`dist/${path}: fonts belong on the font site`)
    else if (hosted.has(unhashed)) errors.push(`dist/${path} is a hosted font file`)
  }
  return errors
}

function siteFiles(root) {
  const walk = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
    )
  return walk(root).map((path) => ({
    path: relative(root, path).replaceAll('\\', '/'),
    size: statSync(path).size,
  }))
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
      if (hostedFontFile.test(id.replaceAll('\\', '/')))
        errors.push(`${chunk} has font file ${id}; fonts are served as files`)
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
  errors.push(...pickerErrors(report))
  errors.push(...pictureLibraryErrors(report))
  const engine = engineChecks(report)
  errors.push(...engine.errors)
  for (const size of engine.sizes)
    console.log(
      `stylepick engine chunk ${size.file}: ${(size.raw / 1024).toFixed(0)} KB, ${(size.gzip / 1024).toFixed(1)} KB gzip, ${(size.brotli / 1024).toFixed(1)} KB Brotli (loaded on demand).`,
    )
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
  const distFiles = siteFiles(dist)
  const pictureSites = report.pictureSites ?? []
  const ownSites = [
    !report.templateSite && 'templates/',
    !report.templateSite && !pictureSites.length && 'templates/img/',
    !report.fontSite && 'fonts/',
  ].filter(Boolean)
  errors.push(...siteLimitErrors(distFiles, ownSites))
  // files per site, as a deploy would split them
  const counts = { dist: 0 }
  const deepestFirst = [...ownSites].sort((a, b) => b.length - a.length)
  for (const file of distFiles) {
    const folder = deepestFirst.find((own) => file.path.startsWith(own))
    const site = folder ? `dist/${folder.slice(0, -1)}` : 'dist'
    counts[site] = (counts[site] ?? 0) + 1
  }
  for (const name of [
    'dist-tmpl',
    'dist-font',
    ...pictureSites.map((_, n) => (n ? `dist-img${n}` : 'dist-img')),
  ]) {
    const site = resolve(dist, '..', name)
    if (
      (name !== 'dist-tmpl' || report.templateSite) &&
      (name !== 'dist-font' || report.fontSite) &&
      existsSync(site)
    )
      counts[name] = siteFiles(site).length
  }
  if (report.templateSite) {
    const site = resolve(dist, '..', 'dist-tmpl')
    if (!existsSync(resolve(site, '_headers')))
      errors.push('Missing template site dist-tmpl/_headers')
    else {
      const files = siteFiles(site)
      errors.push(...hostLimitErrors('dist-tmpl', files))
      if (pictureSites.length) errors.push(...picturesInSiteErrors('dist-tmpl', files, 'img/'))
      else if (!existsSync(resolve(site, 'img')))
        errors.push('Missing the pictures in dist-tmpl/img/')
    }
  } else if (!existsSync(resolve(dist, 'templates', 'catalog')))
    errors.push('Missing the template files in dist/templates/')
  else if (!pictureSites.length && !existsSync(resolve(dist, 'templates', 'img')))
    errors.push('Missing the pictures in dist/templates/img/')
  // the picture sites (docs/spec/architecture.md, Pictures site): site N in dist-img<N>/
  pictureSites.forEach((_, n) => {
    const name = n ? `dist-img${n}` : 'dist-img'
    const site = resolve(dist, '..', name)
    if (!existsSync(resolve(site, '_headers'))) errors.push(`Missing picture site ${name}/_headers`)
    else errors.push(...hostLimitErrors(name, siteFiles(site)))
  })
  if (pictureSites.length) errors.push(...picturesInSiteErrors('dist', distFiles, 'templates/img/'))
  if (report.fontSite) {
    const site = resolve(dist, '..', 'dist-font')
    if (!existsSync(resolve(site, '_headers'))) errors.push('Missing font site dist-font/_headers')
    else errors.push(...hostLimitErrors('dist-font', siteFiles(site)))
    const hosted = new Set(
      siteFiles(resolve(root, 'packages/fonts/hosted'))
        .map((file) => file.path.split('/').pop())
        .filter((name) => name.endsWith('.woff2')),
    )
    errors.push(...fontsInSiteErrors(distFiles, hosted))
  } else if (!existsSync(resolve(dist, 'fonts', 'manifest.json')))
    errors.push('Missing the font files in dist/fonts/')
  const templateRoot = report.templateSite
    ? resolve(dist, '..', 'dist-tmpl')
    : resolve(dist, 'templates')
  const pickerFolder = resolve(templateRoot, 'stylepick')
  const pickerFiles = existsSync(pickerFolder)
    ? readdirSync(pickerFolder, { recursive: true })
        .map((path) => String(path).replaceAll('\\', '/'))
        .filter((path) => /\/picker\/[^/]+\.json$/.test(path))
        .map((path) => ({
          path,
          gzip: gzipSync(readFileSync(resolve(pickerFolder, path)), { level: 9 }).length,
        }))
    : []
  errors.push(...pickerDataErrors(pickerFiles))
  const libraryFolder = resolve(templateRoot, 'library')
  const libraryFiles = existsSync(libraryFolder)
    ? readdirSync(libraryFolder).map((path) => ({
        path,
        gzip: gzipSync(readFileSync(resolve(libraryFolder, path)), { level: 9 }).length,
      }))
    : []
  errors.push(...pictureIndexErrors(libraryFiles))
  console.log(
    `picture index: ${libraryFiles.length} files, largest ${(Math.max(0, ...libraryFiles.map((f) => f.gzip)) / 1024).toFixed(1)} KB gzip, ${(libraryFiles.reduce((a, f) => a + f.gzip, 0) / 1024).toFixed(1)} KB gzip together.`,
  )
  const largest = (kind) =>
    Math.max(0, ...pickerFiles.filter((f) => f.path.includes(`/${kind}-`)).map((f) => f.gzip))
  console.log(
    `stylepick picker data: ${pickerFiles.length} files, largest browse ${(largest('browse') / 1024).toFixed(1)} KB gzip, largest search ${(largest('search') / 1024).toFixed(1)} KB gzip.`,
  )
  const summary = JSON.parse(
    readFileSync(resolve(root, 'packages/templates/src/index.json'), 'utf8'),
  )
  for (const category of new Set(summary.map((m) => m.category)))
    for (const folder of ['catalog', 'search', 'layout'])
      if (!existsSync(resolve(templateRoot, folder, `${category}.json`)))
        errors.push(`Missing template ${folder}/${category}.json`)
  for (const lang of JSON.parse(
    readFileSync(resolve(root, 'packages/templates/src/lexicon-langs.json'), 'utf8'),
  ))
    if (!existsSync(resolve(templateRoot, 'search', `lexicon.${lang}.json`)))
      errors.push(`Missing template search/lexicon.${lang}.json`)
  if (!worker.includes("'gladoffice-templates'"))
    errors.push('Service worker has no template cache')
  if (!worker.includes("'gladoffice-fonts'")) errors.push('Service worker has no font cache')
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  } else
    console.log(
      `Browser graph clean; ${(report.initialJavaScriptBrotli / 1024).toFixed(1)} KiB Brotli initial JavaScript; every editor lazy; static output complete.\nFiles per site: ${Object.entries(
        counts,
      )
        .map(([site, count]) => `${site} ${count.toLocaleString('en')}`)
        .join(', ')}.`,
    )
}
