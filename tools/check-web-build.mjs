// SPDX-License-Identifier: Apache-2.0
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { constants, gzipSync } from 'node:zlib'
import {
  libraryBudget,
  libraryCatalogs,
  musicLibraryErrors,
} from '../packages/music-library/scripts/budgets.mjs'
import { misroutedFiles, readSiteWorkers } from '../apps/web/config/site-workers.ts'
import { RARE_HAN } from '../packages/cli/src/rare-han-pin.ts'
import { kindsWith } from '../apps/web/src/shell-registry.ts'
import { decodeSummary } from '../packages/templates/scripts/summary-core.mjs'
import {
  checkModuleGraph,
  chunkCycleErrors,
  docsTextErrors,
  feature3dOffErrors,
  featureLivingOffErrors,
  featureSvgOffErrors,
  middleClickOpeningErrors,
  audioEffectOpeningErrors,
  audioOfflineErrors,
  packageFolderOpeningErrors,
  platformEntryErrors,
  openingListErrors,
  preloadErrors,
  shellInEditorErrors,
  onUseOpeningErrors,
  slidesCssErrors,
} from './check-web-build/graph.mjs'
import {
  FIRST_OPEN_MS,
  firstOpenLine,
  firstOpenModels,
  firstOpenTimeErrors,
  manifestGraph,
  openingList,
} from './check-web-build/first-open-time.mjs'
import { actionsTable } from './check-web-build/actions.mjs'
import {
  brotli11,
  engineChecks,
  engineWorkerLoadErrors,
  measureTemplateData,
  pickerDataErrors,
  pickerErrors,
  pictureIndexErrors,
  pictureLibraryErrors,
  templateDataErrors,
  templateDataSizes,
  templateShardErrors,
} from './check-web-build/templates.mjs'
import {
  IMAGE_EDITOR_BROTLI,
  imageChunkErrors,
  imageEditorChecks,
  pdfPictureDecoderErrors,
  PICTURE_FIRST_OPEN_BROTLI,
  pictureFirstOpen,
  pictureFormatChecks,
  pictureLazyErrors,
  slidesConversionErrors,
} from './check-web-build/pictures.mjs'
import {
  codeConvertErrors,
  convertErrors,
  decoderErrors,
  decoderFile,
  MODEL3D_VIEWER_BROTLI,
  codeLayerLazyErrors,
  lightfieldLazyErrors,
  model3dLazyErrors,
  model3dViewerChecks,
  pictureBatchErrors,
  svgArtworkErrors,
  unknownFileErrors,
  aiMarkErrors,
  versionHistoryErrors,
  fileLockErrors,
  lazyShellPrecacheErrors,
  videoFirstOpenErrors,
  viewerChecks,
} from './check-web-build/viewers.mjs'
import { flyThroughLazyErrors, flyThroughRuntimeChecks } from './check-web-build/fly-through.mjs'
import { packedCopyErrors, readPins } from './check-web-build/packs.mjs'
import {
  cliDownloadErrors,
  converterErrors,
  fontsInSiteErrors,
  fontStylesheetErrors,
  hostLimitErrors,
  nearLimitWarnings,
  picturesInSiteErrors,
  rasterFormatErrors,
  siteFiles,
  siteOfFile,
  styleSiteOwnFolders,
  templatePictureErrors,
  trueTypeFaceErrors,
  unbundledUrlErrors,
  workerSiteErrors,
} from './check-web-build/sites.mjs'

export {
  SHEETS_FIRST_OPEN_BROTLI,
  DOCS_FIRST_OPEN_BROTLI,
  WORKER_FILES,
  checkModuleGraph,
  chunkCycleErrors,
  docsTextErrors,
  openingListErrors,
  preloadErrors,
  shellInEditorErrors,
  SLIDES_FIRST_OPEN_CSS_BROTLI,
  slidesCssErrors,
  feature3dOffErrors,
  featureLivingOffErrors,
  featureSvgOffErrors,
  middleClickOpeningErrors,
  packageFolderOpeningErrors,
  platformEntryErrors,
  audioEffectOpeningErrors,
  audioOfflineErrors,
  onUseOpeningErrors,
} from './check-web-build/graph.mjs'
export {
  FIRST_OPEN_MS,
  REFERENCE_PROFILE,
  firstOpenModels,
  firstOpenTimeErrors,
  manifestGraph,
  modelFirstOpen,
  openingLevels,
} from './check-web-build/first-open-time.mjs'
export {
  PICKER_BROWSE_GZIP,
  PICKER_SEARCH_GZIP,
  PICKER_NAMES_GZIP,
  PICKER_GZIP,
  PROMPT_GZIP,
  ENGINE_GZIP,
  templateDataErrors,
  templateDataSizes,
  templateShardErrors,
  pickerErrors,
  PICTURE_INDEX_GZIP,
  pictureLibraryErrors,
  pictureIndexErrors,
  pickerDataErrors,
  engineChecks,
  engineWorkerLoadErrors,
} from './check-web-build/templates.mjs'
export {
  IMAGE_EDITOR_BROTLI,
  PICTURE_FIRST_OPEN_BROTLI,
  imageChunkErrors,
  imageEditorChecks,
  pictureFirstOpen,
  pictureFormatChecks,
  pictureLazyErrors,
  slidesConversionErrors,
  pdfPictureDecoderErrors,
} from './check-web-build/pictures.mjs'
export {
  FLY_THROUGH_RUNTIME_BROTLI,
  flyThroughLazyErrors,
  flyThroughRuntimeChecks,
} from './check-web-build/fly-through.mjs'
export {
  VIEWER_FIRST_OPEN_BROTLI,
  model3dLazyErrors,
  lightfieldLazyErrors,
  codeLayerLazyErrors,
  MODEL3D_VIEWER_BROTLI,
  model3dViewerChecks,
  decoderErrors,
  viewerChecks,
  videoFirstOpenErrors,
  svgArtworkErrors,
  codeConvertErrors,
  unknownFileErrors,
  pictureBatchErrors,
  convertErrors,
  aiMarkErrors,
  versionHistoryErrors,
  fileLockErrors,
  lazyShellPrecacheErrors,
} from './check-web-build/viewers.mjs'
export {
  cliDownloadErrors,
  hostLimitErrors,
  nearLimitWarnings,
  headerFileErrors,
  workerSiteErrors,
  CONVERTER_PIECE_BYTES,
  converterErrors,
  siteLimitErrors,
  styleSiteOwnFolders,
  templatePictureErrors,
  picturesInSiteErrors,
  fontsInSiteErrors,
  RASTER_EXCEPTIONS,
  rasterFormatErrors,
  trueTypeFaceErrors,
  fontStylesheetErrors,
  siteFiles,
} from './check-web-build/sites.mjs'
export { musicLibraryErrors }

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const dist = resolve(root, process.argv[2] ?? 'dist')
  const report = JSON.parse(readFileSync(resolve(dist, 'gladoffice-build.json'), 'utf8'))
  const errors = checkModuleGraph(report)
  errors.push(...feature3dOffErrors(report))
  errors.push(...featureSvgOffErrors(report))
  errors.push(...featureLivingOffErrors(report))
  // the packed files the build copied, against their pins (architecture.md, Large files
  // outside git)
  const packedStart = performance.now()
  const deploy = process.argv[3] === '--deploy'
  const packed = packedCopyErrors({ dist, report, pins: readPins(dist, root), deploy })
  errors.push(...packed.errors)
  console.log(
    `Packed files: ${packed.checked.toLocaleString('en')} built copies checked against packs.json (${packed.hashed.toLocaleString('en')} hashed) in ${Math.round(performance.now() - packedStart)} ms.`,
  )
  errors.push(...pickerErrors(report))
  errors.push(...pictureLibraryErrors(report))
  const engine = engineChecks(report)
  errors.push(...engine.errors)
  errors.push(...engineWorkerLoadErrors(report, dist))
  const picture = imageEditorChecks(report)
  errors.push(...picture.errors)
  // the source's languages, so one left out of the build is named
  const lateLocales = readdirSync(resolve(root, 'packages/image-editor/src/late/locales'))
    .filter((name) => name.endsWith('.ts') && name !== 'en.ts')
    .map((name) => name.slice(0, -3))
  errors.push(...imageChunkErrors(report, lateLocales))
  const previewPreload = JSON.parse(readFileSync(resolve(dist, 'editor-preload.json'), 'utf8'))
  const pictureOpen = pictureFirstOpen(previewPreload, report)
  errors.push(...pictureOpen.errors)
  console.log(
    `Image editor: first open ${(pictureOpen.bytes / 1024).toFixed(1)} KiB Brotli (cap ${PICTURE_FIRST_OPEN_BROTLI / 1024} KiB), whole editor ${(picture.sizes.editor / 1024).toFixed(1)} KiB Brotli (budget ${IMAGE_EDITOR_BROTLI / 1024} KiB), patch worker ${(picture.sizes.patch / 1024).toFixed(1)} KiB (loaded on use).`,
  )
  const formats = pictureFormatChecks(report)
  errors.push(...formats.errors)
  errors.push(...pictureLazyErrors(report))
  errors.push(...slidesConversionErrors(report, previewPreload))
  errors.push(...codeConvertErrors(report))
  errors.push(...unknownFileErrors(report))
  errors.push(...pictureBatchErrors(report, previewPreload))
  errors.push(...convertErrors(report, previewPreload))
  errors.push(...aiMarkErrors(report, previewPreload))
  errors.push(...versionHistoryErrors(report, previewPreload))
  errors.push(...fileLockErrors(report, previewPreload))
  errors.push(...pdfPictureDecoderErrors(report))
  console.log(
    `Picture formats (loaded on use): ${Object.entries(formats.sizes)
      .map(([name, brotli]) => `${name} ${(brotli / 1024).toFixed(1)} KiB`)
      .join(', ')} Brotli.`,
  )
  for (const size of engine.sizes)
    console.log(
      `stylepick engine chunk ${size.file}: ${(size.raw / 1024).toFixed(0)} KB, ${(size.gzip / 1024).toFixed(1)} KB gzip, ${(size.brotli / 1024).toFixed(1)} KB Brotli (loaded on demand).`,
    )
  const viewers = viewerChecks(report)
  errors.push(...viewers.errors)
  errors.push(...decoderErrors(report))
  errors.push(...model3dLazyErrors(report))
  errors.push(...lightfieldLazyErrors(report))
  errors.push(...codeLayerLazyErrors(report))
  // the fly-through (docs/spec/fly-through.md, 7)
  errors.push(...flyThroughLazyErrors(report))
  const flyThroughRuntimes = flyThroughRuntimeChecks(report)
  errors.push(...flyThroughRuntimes.errors)
  console.log(
    `FlyThrough runtimes (exported decks and websites only): ${Object.entries(
      flyThroughRuntimes.sizes,
    )
      .map(([kind, bytes]) => `${kind} ${(bytes / 1024).toFixed(1)} KiB`)
      .join(', ')} Brotli.`,
  )
  errors.push(...designMdErrors(report))
  const viewer3d = model3dViewerChecks(report)
  errors.push(...viewer3d.errors)
  console.log(
    `Website 3D viewer (exported sites only): ${(viewer3d.bytes / 1024).toFixed(1)} KiB Brotli (budget ${MODEL3D_VIEWER_BROTLI / 1024} KiB).`,
  )
  const decoders = (report.sizes ?? []).filter(({ file }) => decoderFile.test(file))
  if (decoders.length)
    console.log(
      `glTF decoder files (loaded on use): ${decoders
        .map(({ file, brotli }) => `${file} ${(brotli / 1024).toFixed(1)} KiB`)
        .join(', ')} Brotli.`,
    )
  errors.push(...videoFirstOpenErrors(report, previewPreload))
  errors.push(...svgArtworkErrors(report, previewPreload))
  console.log(
    `Viewers and Audio, own first-open code: ${Object.entries(viewers.sizes)
      .map(([kind, size]) => `${kind} ${(size / 1024).toFixed(1)} KiB`)
      .join(', ')} Brotli.`,
  )
  // every kind of the build: the SVG and 3D editors only with their switches on
  // (architecture.md, Feature switches)
  for (const kind of kindsWith({
    '3d': report.feature3d !== false,
    svg: report.featureSvg !== false,
  })) {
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
  // the first paint needs only the HTML and its CSS (shell.md, Home › Heading first)
  for (const tag of readFileSync(resolve(dist, 'index.html'), 'utf8').match(
    /<(script type="module"|link rel="modulepreload")[^>]*>/g,
  ) ?? [])
    if (!tag.includes('fetchpriority="low"'))
      errors.push(`index.html loads a script without fetchpriority="low": ${tag}`)
  // Every speculative or precached path must exist: a dangling preload entry is a
  // wasted 404, and one in the shell precache makes cache.addAll() reject install.
  const preload = JSON.parse(readFileSync(resolve(dist, 'editor-preload.json'), 'utf8'))
  errors.push(
    ...preloadErrors(preload, (file) => {
      const path = resolve(dist, file)
      return existsSync(path) ? statSync(path).size : undefined
    }),
  )
  errors.push(
    ...openingListErrors(preload, (kind) => {
      const path = resolve(dist, openingList(kind))
      return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
    }),
  )
  const brotliOf = new Map(report.sizes.map((entry) => [entry.file, entry.brotli]))
  errors.push(...slidesCssErrors(preload, (file) => brotliOf.get(file)))
  for (const kind of Object.keys(preload.editors))
    if (!preload.opening?.[kind]?.length) errors.push(`No opening list recorded for ${kind}`)
  errors.push(...middleClickOpeningErrors(preload))
  errors.push(...packageFolderOpeningErrors(preload, report))
  errors.push(...platformEntryErrors(report))
  errors.push(...audioEffectOpeningErrors(preload))
  errors.push(...audioOfflineErrors(preload, report))
  errors.push(...onUseOpeningErrors(preload, report))
  const viteManifest = JSON.parse(readFileSync(resolve(dist, '.vite', 'manifest.json'), 'utf8'))
  errors.push(...docsTextErrors(report, viteManifest))
  errors.push(...chunkCycleErrors(viteManifest))
  errors.push(...shellInEditorErrors(viteManifest))
  // each first open's modelled time (quality.md, Budgets, First-open time)
  const graph = manifestGraph(viteManifest)
  const models = firstOpenModels(preload, graph, report)
  errors.push(...firstOpenTimeErrors(models))
  for (const [kind, model] of Object.entries(models))
    console.log(firstOpenLine(kind, model, FIRST_OPEN_MS[kind]))
  console.log('Common actions (cold, after the opening and the shell; quality.md, Budgets):')
  console.log(actionsTable({ report, preload, graph }).join('\n'))
  const worker = readFileSync(resolve(dist, 'sw.js'), 'utf8')
  const shellList = /const SHELL = (\[[^\]]*\])/.exec(worker)
  if (!shellList) errors.push('Service worker shell precache list not found')
  else {
    const shellFiles = JSON.parse(shellList[1])
    for (const file of shellFiles)
      if (!existsSync(resolve(dist, file))) errors.push(`Shell precache names missing ${file}`)
    errors.push(...lazyShellPrecacheErrors(report, shellFiles))
    // a first open offline reads its kind's opening list from the precache
    for (const kind of Object.keys(preload.opening ?? {}))
      if (!shellFiles.includes(openingList(kind)))
        errors.push(`Shell precache misses ${openingList(kind)}`)
    // the UI font is there from the first paint, online and offline (shell.md, One UI font)
    for (const page of ['index.html', 'editor.html']) {
      const fonts = [
        ...readFileSync(resolve(dist, page), 'utf8').matchAll(
          /<link rel="preload" href="\.\/(assets\/Inter-latin-[\w-]+\.woff2)" as="font" type="font\/woff2" crossorigin>/g,
        ),
      ].map((match) => match[1])
      if (fonts.length !== 1 || fonts[0].startsWith('assets/Inter-latin-ext-'))
        errors.push(`${page} preloads ${fonts.length} Inter Latin fonts, not one: ${fonts}`)
      else if (!existsSync(resolve(dist, fonts[0])) || !shellFiles.includes(fonts[0]))
        errors.push(`${page} preloads ${fonts[0]}, missing from dist or the shell precache`)
    }
  }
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
  errors.push(...unbundledUrlErrors(dist, distFiles))
  const pictureSites = report.pictureSites ?? []
  // the font sites, in order (a report from before 2026-11-19 names one, fontSite)
  const fontSites = report.fontSites ?? (report.fontSite ? [report.fontSite] : [])
  const fontSiteName = (n) => (n ? `dist-font${n}` : 'dist-font')
  const ownSites = /** @type {string[]} */ (
    [
      !report.templateSite && 'templates/',
      !report.templateSite && !pictureSites.length && 'templates/img/',
      !report.fontSite && 'fonts/',
    ].filter(Boolean)
  )
  // each Worker's folder on its own: the app's, and the style, Help and docs sites built beside it
  const workers = readSiteWorkers(root)
  const counts = /** @type {Record<string, number>} */ ({})
  for (const host of workers) {
    const name = host.directory
    const folder = host.site === 'app' ? dist : resolve(dist, '..', name)
    if (host.site !== 'app' && !existsSync(resolve(folder, '_headers'))) continue
    const files = host.site === 'app' ? distFiles : siteFiles(folder)
    const own = { app: ownSites, styles: styleSiteOwnFolders, help: [], docs: [] }[host.site]
    const headers = readFileSync(resolve(folder, '_headers'), 'utf8')
    errors.push(
      ...workerSiteErrors(name, files, headers, own, (paths) =>
        misroutedFiles(host, paths, workers),
      ),
    )
    errors.push(...rasterFormatErrors(name, files))
    const deepestFirst = [...own].sort((a, b) => b.length - a.length)
    for (const file of files) {
      const { site } = siteOfFile(file.path, deepestFirst, name)
      counts[site] = (counts[site] ?? 0) + 1
    }
  }
  const converterLists = Object.fromEntries(
    distFiles
      .filter((file) => /^convert\/[^/]+\/parts\.json$/.test(file.path))
      .map((file) => [file.path, JSON.parse(readFileSync(resolve(dist, file.path), 'utf8'))]),
  )
  errors.push(...converterErrors(distFiles, converterLists, deploy))
  if (Object.keys(converterLists).length)
    console.log(
      `Converter: ${Object.keys(converterLists).length} modules, ${distFiles.filter((file) => file.path.startsWith('convert/')).length} files.`,
    )
  // files per site, as a deploy splits them (the Workers' folders counted above)
  for (const name of [
    'dist-tmpl',
    ...fontSites.map((_, n) => fontSiteName(n)),
    ...pictureSites.map((_, n) => (n ? `dist-img${n}` : 'dist-img')),
    'dist-styles-thumb',
    'dist-styles-preview',
  ]) {
    const site = resolve(dist, '..', name)
    if ((name !== 'dist-tmpl' || report.templateSite) && existsSync(site))
      counts[name] = siteFiles(site).length
  }
  // the asset sites built beside dist (the Workers' folders were checked above)
  for (const name of Object.keys(counts))
    if (
      /^dist-[\w-]+$/.test(name) &&
      !workers.some((host) => host.directory === name) &&
      existsSync(resolve(dist, '..', name))
    )
      errors.push(...rasterFormatErrors(name, siteFiles(resolve(dist, '..', name))))
  // the style site's thumbnail and preview sites, when it was built with them
  for (const name of ['dist-styles-thumb', 'dist-styles-preview']) {
    const site = resolve(dist, '..', name)
    if (existsSync(site)) errors.push(...hostLimitErrors(name, siteFiles(site)))
  }
  if (report.templateSite) {
    const site = resolve(dist, '..', 'dist-tmpl')
    if (!existsSync(resolve(site, '_headers')))
      errors.push('Missing template site dist-tmpl/_headers')
    else {
      const files = siteFiles(site)
      errors.push(...hostLimitErrors('dist-tmpl', files))
      if (pictureSites.length) errors.push(...picturesInSiteErrors('dist-tmpl', files, 'img/'))
    }
  } else if (!existsSync(resolve(dist, 'templates', 'catalog')))
    errors.push('Missing the template files in dist/templates/')
  // the template pictures, or the picture sites (docs/spec/architecture.md, Pictures site):
  // site N in dist-img<N>/; a sparse build has none
  const pictureChecks = templatePictureErrors(report, (site, path) =>
    existsSync(resolve(site === 'dist' ? dist : resolve(dist, '..', site), path)),
  )
  errors.push(...pictureChecks.errors)
  if (pictureChecks.skipped.length)
    console.warn(
      `A sparse build (GLADOFFICE_SPARSE_BUILD=1, never deployed): skipped ${pictureChecks.skipped.join('; ')}.`,
    )
  pictureSites.forEach((_, n) => {
    const name = n ? `dist-img${n}` : 'dist-img'
    const site = resolve(dist, '..', name)
    if (existsSync(resolve(site, '_headers')))
      errors.push(...hostLimitErrors(name, siteFiles(site)))
  })
  if (pictureSites.length) errors.push(...picturesInSiteErrors('dist', distFiles, 'templates/img/'))
  errors.push(
    ...cliDownloadErrors(dist, RARE_HAN.path),
    ...trueTypeFaceErrors(
      distFiles
        .filter((file) => file.path.startsWith('assets/') && file.path.endsWith('.css'))
        .map(({ path }) => ({ path, text: readFileSync(resolve(dist, path), 'utf8') })),
    ),
  )
  if (fontSites.length) {
    // each font site on its own (docs/spec/architecture.md, Fonts site): its families, by slug
    const catalogue = resolve(dist, '..', 'dist-font', 'manifest.json')
    fontSites.forEach((base, n) => {
      const name = fontSiteName(n)
      const site = resolve(dist, '..', name)
      if (!existsSync(resolve(site, '_headers'))) errors.push(`Missing font site ${name}/_headers`)
      else if (!existsSync(catalogue)) errors.push('Missing font site dist-font/manifest.json')
      else
        errors.push(
          ...hostLimitErrors(name, siteFiles(site)),
          ...fontStylesheetErrors(name, site, base, { manifest: catalogue, number: n }),
        )
    })
    const hosted = new Set(
      siteFiles(resolve(root, 'packages/fonts/hosted'))
        .map((file) => file.path.split('/').pop())
        .filter((name) => name.endsWith('.woff2')),
    )
    errors.push(...fontsInSiteErrors(distFiles, hosted))
  } else if (!existsSync(resolve(dist, 'fonts', 'manifest.json')))
    errors.push('Missing the font files in dist/fonts/')
  else errors.push(...fontStylesheetErrors('dist/fonts', resolve(dist, 'fonts')))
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
  // the picture index sits in a folder named by its content, library/<hash>/
  // (apps/web/config/template-site.ts, libraryFolder)
  const libraryRoot = resolve(templateRoot, 'library')
  const libraryFolder =
    (existsSync(libraryRoot) &&
      readdirSync(libraryRoot)
        .map((name) => resolve(libraryRoot, name))
        .find((dir) => existsSync(resolve(dir, 'index.json')))) ||
    libraryRoot
  const libraryFiles = existsSync(libraryFolder)
    ? readdirSync(libraryFolder).map((path) => ({
        path,
        gzip: gzipSync(readFileSync(resolve(libraryFolder, path)), { level: 9 }).length,
      }))
    : []
  const libraryHead = existsSync(resolve(libraryFolder, 'index.json'))
    ? JSON.parse(readFileSync(resolve(libraryFolder, 'index.json'), 'utf8'))
    : undefined
  errors.push(...pictureIndexErrors(libraryFiles, libraryHead))
  console.log(
    `picture index: ${libraryFiles.length} files (${libraryHead?.extra?.length ?? 0} extra shards, ${libraryFiles.filter((f) => f.path.endsWith('.text.json')).length} sentence files), largest ${(Math.max(0, ...libraryFiles.map((f) => f.gzip)) / 1024).toFixed(1)} KB gzip, ${(libraryFiles.reduce((a, f) => a + f.gzip, 0) / 1024).toFixed(1)} KB gzip together.`,
  )
  const largest = (kind) =>
    Math.max(0, ...pickerFiles.filter((f) => f.path.includes(`/${kind}-`)).map((f) => f.gzip))
  console.log(
    `stylepick picker data: ${pickerFiles.length} files, largest browse ${(largest('browse') / 1024).toFixed(1)} KB gzip, largest search ${(largest('search') / 1024).toFixed(1)} KB gzip.`,
  )
  const summary = decodeSummary(
    JSON.parse(readFileSync(resolve(root, 'packages/templates/src/index.json'), 'utf8')),
  )
  for (const [lang, count] of Object.entries(
    JSON.parse(readFileSync(resolve(root, 'packages/templates/src/lexicon-shards.json'), 'utf8')),
  ))
    for (let n = 0; n < count; n++)
      if (!existsSync(resolve(templateRoot, 'search', `lexicon.${lang}.${n}.json`)))
        errors.push(`Missing template search/lexicon.${lang}.${n}.json`)
  // the templates in their fixed shards (architecture.md, Templates, Template shards)
  const shardFolder = resolve(templateRoot, 'template')
  const shardPaths = existsSync(shardFolder)
    ? readdirSync(shardFolder).map((name) => `template/${name}`)
    : []
  errors.push(
    ...templateShardErrors([
      ...readdirSync(templateRoot, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name),
      ...shardPaths,
    ]),
  )
  const shardSizes = shardPaths.map((path) => statSync(resolve(templateRoot, path)).size)
  console.log(
    `template shards: ${shardPaths.length}, largest ${(Math.max(0, ...shardSizes) / 1024).toFixed(0)} KiB, ${(shardSizes.reduce((a, b) => a + b, 0) / 1024 / 1024).toFixed(0)} MiB together.`,
  )
  const templateData = await measureTemplateData(templateRoot)
  errors.push(...templateDataErrors(templateData, new Set(summary.map((m) => m.category))))
  const sizes = templateDataSizes(templateData)
  const kib = (size) =>
    `${(size.brotli / 1024).toFixed(1)} KiB Brotli (${(size.gzip / 1024).toFixed(1)} gzip)`
  const gzipSize = (bytes) => `${(bytes / 1024).toFixed(1)} KiB gzip`
  console.log(
    `template data per category, catalogue / search text / index / CJK:\n${sizes.categories
      .map(
        (c) =>
          `  ${c.category}: ${kib(c.catalogue)} / ${kib(c.search)} / ${gzipSize(c.idx)} / ${gzipSize(c.cjk)}`,
      )
      .join(
        '\n',
      )}\nTemplate library: catalogue ${kib(sizes.all.catalogue)}, search text ${kib(sizes.all.search)}, index ${gzipSize(sizes.all.idx)}, CJK ${gzipSize(sizes.all.cjk)}; ${sizes.shards.count} lexicon shards, ${(sizes.shards.brotli / 1024).toFixed(1)} KiB Brotli together, largest ${(sizes.shards.largest / 1024).toFixed(1)}.`,
  )
  // the music library: on its own origin (dist-music/, an R2 bucket), else with the templates
  const musicFolder = report.musicSite
    ? resolve(dist, '..', 'dist-music')
    : resolve(templateRoot, 'music')
  // the main catalogue and the shards it names (Served files, `video/`)
  const music = libraryCatalogs((path) => {
    const file = resolve(musicFolder, path)
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  })
  const musicPieces = music?.pieces ?? null
  const musicFiles = existsSync(musicFolder)
    ? await Promise.all(
        siteFiles(musicFolder).map(async ({ path, size }) => ({
          path,
          size,
          brotli:
            libraryBudget(path) === undefined
              ? undefined
              : (
                  await brotli11(readFileSync(resolve(musicFolder, path)), {
                    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
                  })
                ).length,
        })),
      )
    : []
  errors.push(...musicLibraryErrors(musicFiles, musicPieces, music?.shards))
  if (musicPieces) {
    const pieceBytes = musicFiles
      .filter((file) => file.path.startsWith('pieces/'))
      .reduce((total, file) => total + file.size, 0)
    console.log(
      `music library: ${musicPieces.length} pieces, ${(pieceBytes / 1024 / 1024).toFixed(1)} MiB; ${musicFiles
        .filter((file) => file.brotli !== undefined)
        .map((file) => `${file.path} ${(file.brotli / 1024).toFixed(1)} KiB`)
        .join(', ')} Brotli.`,
    )
  }
  if (!worker.includes("'gladoffice-templates'"))
    errors.push('Service worker has no template cache')
  if (!worker.includes("'gladoffice-fonts'")) errors.push('Service worker has no font cache')
  const warnings = nearLimitWarnings(
    counts,
    workers.map((host) => host.directory),
  )
  if (warnings.length) console.warn(warnings.join('\n'))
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

/**
 * The DESIGN.md parser (stylepick.md 8.1, Importing a DESIGN.md as a theme): stylepick's
 * `designmd` modules load on the import action only, so none is in the initial shell or in
 * any editor's first open: errors for each of its modules there.
 */
export function designMdErrors(report) {
  // inside the function: main() runs at load, before a top-level const below it is set
  const designMdModule = /packages\/stylepick\/src\/designmd\//
  const errors = []
  const opens = [
    ['the initial shell', (report.initialJavaScript ?? []).map(({ file }) => file)],
    ...Object.entries(report.firstOpen ?? {}).map(([kind, files]) => [
      `${kind}'s first open`,
      files,
    ]),
  ]
  for (const [where, files] of opens)
    for (const file of new Set(files))
      for (const id of report.modules?.[file] ?? [])
        if (designMdModule.test(id.replaceAll('\\', '/')))
          errors.push(`The DESIGN.md parser entered ${where}: ${id}`)
  return errors
}
