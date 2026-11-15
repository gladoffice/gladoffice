// SPDX-License-Identifier: Apache-2.0
// The module graph rules tools/check-web-build.mjs applies to every web build.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import {
  checkModuleGraph,
  feature3dOffErrors,
  featureSvgOffErrors,
  codeConvertErrors,
  unknownFileErrors,
  converterErrors,
  DOCS_FIRST_OPEN_BROTLI,
  fontStylesheetErrors,
  fontsInSiteErrors,
  trueTypeFaceErrors,
  rasterFormatErrors,
  headerFileErrors,
  hostLimitErrors,
  WORKER_FILES,
  workerSiteErrors,
  picturesInSiteErrors,
  pickerErrors,
  pictureIndexErrors,
  pictureLibraryErrors,
  pictureFormatChecks,
  pictureLazyErrors,
  slidesConversionErrors,
  pdfPictureDecoderErrors,
  pictureBatchErrors,
  pictureFirstOpen,
  imageEditorChecks,
  PICTURE_FIRST_OPEN_BROTLI,
  IMAGE_EDITOR_BROTLI,
  PICTURE_INDEX_GZIP,
  pickerDataErrors,
  PICKER_GZIP,
  PICKER_NAMES_GZIP,
  PROMPT_GZIP,
  engineChecks,
  ENGINE_GZIP,
  FIRST_OPEN_REQUESTS,
  firstOpenRequestErrors,
  PICKER_BROWSE_GZIP,
  PICKER_SEARCH_GZIP,
  preloadErrors,
  SHEETS_FIRST_OPEN_BROTLI,
  SLIDES_FIRST_OPEN_CSS_BROTLI,
  slidesCssErrors,
  siteLimitErrors,
  templatePictureErrors,
  styleSiteOwnFolders,
  templateDataErrors,
  templateDataSizes,
  musicLibraryErrors,
  viewerChecks,
  VIEWER_FIRST_OPEN_BROTLI,
  decoderErrors,
  model3dLazyErrors,
  model3dViewerChecks,
  videoFirstOpenErrors,
  svgArtworkErrors,
} from '../check-web-build.mjs'
import { LIBRARY_BUDGETS } from '../../packages/music-library/scripts/budgets.mjs'
import { CATALOGUE_BUDGETS } from '../../packages/templates/scripts/catalog-files.mjs'

const report = (initialModules, bytes = 20 * 1024) => ({
  initialJavaScriptBrotli: bytes,
  initialJavaScript: [{ file: 'assets/index.js' }],
  modules: {
    'assets/index.js': ['apps/web/src/main.ts', ...initialModules],
    'assets/docs.js': ['apps/docs/src/web/mount.ts'],
  },
})

test('the initial JavaScript stays under the budget', () => {
  assert.deepEqual(checkModuleGraph(report([])), [])
  assert.match(checkModuleGraph(report([], 151 * 1024)).join(), /over 150 KiB/)
})

test('editor code in the initial shell fails the build check', () => {
  for (const id of [
    '/repo/apps/sheets/src/web/index.ts',
    '/repo/packages/artboard/src/mount.ts',
    '/repo/packages/pptx-render/src/metrics.ts',
    '/repo/packages/pptx-artboard/src/import.ts',
    '/repo/node_modules/@univerjs/core/lib/es/index.js',
    'C:\\repo\\packages\\docs-core\\src\\index.ts',
  ])
    assert.match(checkModuleGraph(report([id])).join(), /entered the initial shell/, id)
  assert.deepEqual(checkModuleGraph(report(['/repo/packages/ui/src/tokens.css'])), [])
})

test('check-web-build keeps music out of the initial shell bundle', () => {
  for (const id of [
    '/repo/apps/music/src/index.ts',
    '/repo/packages/music-core/src/synth/render.ts',
    '/repo/node_modules/vexflow/build/esm/src/stave.js',
    '/repo/node_modules/@tonaljs/chord/dist/index.mjs',
  ])
    assert.match(checkModuleGraph(report([id])).join(), /entered the initial shell/, id)
})

test('the SVG editor stays out of the initial shell', () => {
  for (const id of ['/repo/apps/svg/src/index.ts', 'C:\\repo\\apps\\svg\\src\\engine\\sample.ts'])
    assert.match(checkModuleGraph(report([id])).join(), /entered the initial shell/, id)
  // a first open of at most 14 requests: measured 13 plus one (svg-editor.md, Shell)
  assert.equal(FIRST_OPEN_REQUESTS.svg, 14)
})

test('the HyperFrames import loads only when a composition is opened', () => {
  // video.md, 5 (Import): the shell's sniff is in the initial shell, the import is not
  assert.deepEqual(checkModuleGraph(report(['/repo/apps/web/src/hyperframes.ts'])), [])
  for (const id of [
    '/repo/packages/artboard/src/export/hyperframes/import.ts',
    'C:\\repo\\packages\\artboard\\src\\export\\hyperframes\\read.ts',
  ])
    assert.match(checkModuleGraph(report([id])).join(), /entered the initial shell/, id)
})

test('Sheets first open stays within its Brotli budget', () => {
  const sheets = (brotli) => ({
    ...report([]),
    firstOpen: { sheets: ['assets/sheets.js', 'assets/sheets.css', 'assets/engine.wasm'] },
    sizes: [
      { file: 'assets/sheets.js', brotli },
      { file: 'assets/sheets.css', brotli: 1024 },
      // the engine WASM is budgeted apart
      { file: 'assets/engine.wasm', brotli: 4096 * 1024 },
    ],
  })
  assert.deepEqual(checkModuleGraph(sheets(SHEETS_FIRST_OPEN_BROTLI - 1024)), [])
  assert.match(
    checkModuleGraph(sheets(SHEETS_FIRST_OPEN_BROTLI)).join(),
    /Sheets first open is \d+ bytes Brotli/,
  )
})

test('Sheets first open excludes the function catalogue and AI surface', () => {
  for (const module of [
    'node_modules/@univerjs/sheets-formula/lib/es/locale/en-US.js',
    'apps/sheets/src/renderer/ai/shared-agent.ts',
    'apps/sheets/src/renderer/plan-operations.ts',
    'apps/sheets/src/renderer/op-executor.ts',
  ]) {
    const build = {
      ...report([]),
      firstOpen: { sheets: ['assets/sheets.js'] },
      sizes: [{ file: 'assets/sheets.js', brotli: 1024 }],
      modules: { 'assets/sheets.js': [module] },
    }
    assert.match(checkModuleGraph(build).join(), /entered Sheets first open/)
    build.firstOpen.sheets = []
    assert.deepEqual(checkModuleGraph(build), [])
  }
})

test('Sheets first open excludes the print layout', () => {
  for (const module of [
    'apps/sheets/src/renderer/print-html.ts',
    'apps/sheets/src/renderer/print-visuals.ts',
  ]) {
    const build = {
      ...report([]),
      firstOpen: { sheets: ['assets/sheets.js'] },
      sizes: [{ file: 'assets/sheets.js', brotli: 1024 }],
      modules: { 'assets/sheets.js': [module] },
    }
    assert.match(checkModuleGraph(build).join(), /entered Sheets first open/)
  }
})

test('Sheets first open excludes the JSON and HTML writers', () => {
  for (const module of [
    'apps/sheets/src/renderer/table-export.ts',
    'apps/sheets/src/shared/json-table.ts',
  ]) {
    const build = {
      ...report([]),
      firstOpen: { sheets: ['assets/sheets.js'] },
      sizes: [{ file: 'assets/sheets.js', brotli: 1024 }],
      modules: { 'assets/sheets.js': [module] },
    }
    assert.match(checkModuleGraph(build).join(), /entered Sheets first open/)
  }
})

test('Sheets first open excludes the workbook visuals', () => {
  const build = {
    ...report([]),
    firstOpen: { sheets: ['assets/sheets.js'] },
    sizes: [{ file: 'assets/sheets.js', brotli: 1024 }],
    modules: { 'assets/sheets.js': ['apps/sheets/src/renderer/WorkbookVisuals.tsx'] },
  }
  assert.match(checkModuleGraph(build).join(), /entered Sheets first open/)
})

test('each editor first open stays within its request budget', () => {
  const files = (count) => Array.from({ length: count }, (_, n) => `assets/f${n}.js`)
  const preload = (count) => ({
    editors: {},
    opening: Object.fromEntries(
      Object.entries(FIRST_OPEN_REQUESTS).map(([kind, budget]) => [
        kind,
        files(Math.min(count, budget)),
      ]),
    ),
  })
  assert.deepEqual(firstOpenRequestErrors(preload(Infinity)), [])
  const over = preload(Infinity)
  over.opening.docs = files(FIRST_OPEN_REQUESTS.docs + 1)
  assert.match(
    firstOpenRequestErrors(over).join(),
    new RegExp(`docs first open downloads ${FIRST_OPEN_REQUESTS.docs + 1} files`),
  )
  // a file listed twice is one request
  over.opening.docs = [...files(FIRST_OPEN_REQUESTS.docs), 'assets/f0.js']
  assert.deepEqual(firstOpenRequestErrors(over), [])
})

test('Docs first open stays within its Brotli budget', () => {
  const docs = (brotli) => ({
    ...report([]),
    firstOpen: { docs: ['assets/docs.js', 'assets/docs.css'] },
    sizes: [
      { file: 'assets/docs.js', brotli },
      { file: 'assets/docs.css', brotli: 1024 },
    ],
  })
  assert.deepEqual(checkModuleGraph(docs(DOCS_FIRST_OPEN_BROTLI - 1024)), [])
  assert.match(
    checkModuleGraph(docs(DOCS_FIRST_OPEN_BROTLI)).join(),
    /Docs first open is \d+ bytes Brotli/,
  )
})

test('Slides first-open CSS stays within its Brotli budget', () => {
  const preload = {
    opening: { slides: ['assets/mount.css', 'assets/mount.js', 'assets/index.css'] },
  }
  const sizes = (css) =>
    new Map([
      ['assets/mount.css', css],
      ['assets/index.css', 1024],
      // its JavaScript does not count
      ['assets/mount.js', 10 * SLIDES_FIRST_OPEN_CSS_BROTLI],
    ])
  const check = (css) => slidesCssErrors(preload, (file) => sizes(css).get(file))
  assert.deepEqual(check(SLIDES_FIRST_OPEN_CSS_BROTLI - 1024), [])
  assert.match(check(SLIDES_FIRST_OPEN_CSS_BROTLI - 1023).join(), /Slides first-open CSS is \d+ bytes/)
})

test("Docs first open holds no other language's dictionaries", () => {
  const build = (module) => ({
    ...report([]),
    firstOpen: { docs: ['assets/docs.js'] },
    modules: { 'assets/docs.js': ['apps/docs/src/web/mount.ts', module] },
  })
  for (const module of [
    'packages/docs-core/src/i18n/app/fr.ts',
    'packages/docs-core/src/i18n/ribbon/zh-TW.ts',
    'packages/docs-core/src/i18n/ai/zh.ts',
  ])
    assert.match(checkModuleGraph(build(module)).join(), /Another language's dictionary/)
  for (const module of [
    'packages/docs-core/src/i18n/app/en.ts',
    'packages/docs-core/src/i18n/ribbon/en.ts',
    'packages/docs-core/src/i18n/strings-editor.ts',
  ])
    assert.deepEqual(checkModuleGraph(build(module)), [])
})

test('Docs first open holds none of the parts it loads on use', () => {
  const build = (module) => ({
    ...report([]),
    firstOpen: { docs: ['assets/docs.js'] },
    modules: { 'assets/docs.js': ['apps/docs/src/web/mount.ts', module] },
  })
  for (const module of [
    'packages/docx-engine/src/metafile.ts',
    'packages/docx-engine/src/tiff.ts',
    'apps/docs/src/web-svelte/Insert.svelte',
    'apps/docs/src/web-svelte/FontDialog.svelte',
    'apps/docs/src/web-svelte/NavigationPane.svelte',
    'node_modules/react/index.js',
    'packages/pptx-engine/src/generate.ts',
    'packages/templates/scripts/detect-lang.mjs',
  ])
    assert.match(
      checkModuleGraph(build(module)).join(),
      /Docs loads on use entered Docs first open/,
    )
  for (const module of [
    'packages/docx-engine/src/image-decoders.ts',
    'apps/docs/src/web-svelte/Find.svelte',
    'apps/docs/src/web-svelte/Ribbon.svelte',
  ])
    assert.deepEqual(checkModuleGraph(build(module)), [])
})

test('Docs first open excludes the font subsetter and its WASM', () => {
  const build = {
    ...report([]),
    firstOpen: { docs: ['assets/docs.js', 'assets/harfbuzz-subset-abc.wasm'] },
    modules: {
      'assets/docs.js': ['apps/docs/src/web/mount.ts', 'packages/pdf-text/src/subset.ts'],
    },
  }
  assert.match(checkModuleGraph(build).join(), /subsetter's WASM entered Docs first open/)
  assert.match(checkModuleGraph(build).join(), /font subsetter entered Docs first open/)
  build.firstOpen.docs = ['assets/docs.js']
  build.modules['assets/docs.js'] = ['apps/docs/src/web/mount.ts']
  assert.deepEqual(checkModuleGraph(build), [])
})

test("a site over the host's file limits fails the build check", () => {
  const files = (count, size = 10) =>
    Array.from({ length: count }, (_, i) => ({ path: `f${i}`, size }))
  // each static-assets Worker's folder: 99,000 files (100,000 a version)
  assert.equal(WORKER_FILES, 99_000)
  assert.deepEqual(hostLimitErrors('dist', files(99_000), WORKER_FILES), [])
  assert.match(
    hostLimitErrors('dist', files(99_001), WORKER_FILES).join(),
    /dist has 99,001 files, over 99,000/,
  )
  // the asset sites, each a free Pages project: 20,000 files
  assert.deepEqual(hostLimitErrors('dist-tmpl', files(20_000)), [])
  assert.match(hostLimitErrors('dist-tmpl', files(20_001)).join(), /20,001 files/)
  // 25 MiB a file on both
  for (const site of ['dist', 'dist-tmpl'])
    assert.match(
      hostLimitErrors(site, [{ path: 'big.webp', size: 25 * 1024 * 1024 + 1 }]).join(),
      /big\.webp is over 25 MiB/,
    )
  assert.deepEqual(hostLimitErrors('dist', [{ path: 'max.bin', size: 25 * 1024 * 1024 }]), [])
})

test("the main site's _headers stays within the static-assets limits", () => {
  // the shipped file; the deploy's origins grow it by a few hundred characters of policy
  // (checked again on the build)
  const shipped = readFileSync(new URL('../../apps/web/public/_headers', import.meta.url), 'utf8')
  assert.deepEqual(headerFileErrors(shipped), [])
  const rules = shipped.split('\n').filter((line) => line.startsWith('/'))
  assert.ok(rules.length <= 80, `${rules.length} rules leave too little room`)
  assert.ok(shipped.split('\n').every((line) => line.length <= 1_500))
  // at most 100 rules and 2,000 characters a line
  const rule = (n) => `/r${n}/*\n  ! Cache-Control\n  Cache-Control: no-cache\n`
  const hundred = Array.from({ length: 100 }, (_, n) => rule(n)).join('')
  assert.deepEqual(headerFileErrors(`# a comment\n${hundred}`), [])
  assert.match(
    headerFileErrors(hundred + rule(100)).join(),
    /dist\/_headers has 101 rules, over 100/,
  )
  const long = `/*\n  Content-Security-Policy: ${'x'.repeat(2_001 - 27)}\n`
  assert.equal(long.split('\n')[1].length, 2_001)
  assert.match(
    headerFileErrors(long).join(),
    /dist\/_headers line 2 has 2,001 characters, over 2,000/,
  )
})

test('missing template pictures fail the build check unless the build is marked sparse', () => {
  // exists(site, path): `site` is dist or a site built beside it
  const only =
    (...present) =>
    (site, path) =>
      present.includes(`${site}/${path}`)
  const local = { templateSite: null, pictureSites: null }
  const tmpl = { templateSite: 'https://tmpl0.gladoffice.com/', pictureSites: null }
  const pictures = {
    ...tmpl,
    pictureSites: ['https://img0.gladoffice.com/', 'https://img1.gladoffice.com/'],
  }
  // strict without the marker
  assert.deepEqual(templatePictureErrors(local, only()), {
    errors: ['Missing the pictures in dist/templates/img/'],
    skipped: [],
  })
  assert.deepEqual(templatePictureErrors(local, only('dist/templates/img')).errors, [])
  assert.deepEqual(templatePictureErrors(tmpl, only()).errors, [
    'Missing the pictures in dist-tmpl/img/',
  ])
  assert.deepEqual(templatePictureErrors(pictures, only('dist-img/_headers')).errors, [
    'Missing picture site dist-img1/_headers',
  ])
  // a marked build skips exactly those checks and names them
  for (const report of [local, tmpl, pictures]) {
    const { errors, skipped } = templatePictureErrors({ ...report, sparse: true }, only())
    assert.deepEqual(errors, [])
    assert.ok(skipped.length > 0)
  }
  assert.deepEqual(templatePictureErrors({ ...local, sparse: true }, only()).skipped, [
    'the template pictures in dist/templates/img/',
  ])
  assert.deepEqual(templatePictureErrors({ ...pictures, sparse: true }, only()).skipped, [
    'the picture sites dist-img/, dist-img1/',
  ])
  // only `true` marks a build sparse
  assert.equal(templatePictureErrors({ ...local, sparse: 'yes' }, only()).errors.length, 1)
})

test('only the per-push E2E build builds sparse', () => {
  const folder = new URL('../../.github/workflows/', import.meta.url)
  const workflows = readdirSync(folder).filter((name) => /\.ya?ml$/.test(name))
  assert.ok(workflows.includes('web.yml'))
  for (const name of workflows) {
    const text = readFileSync(new URL(name, folder), 'utf8')
    const sparse = text.match(/GLADOFFICE_SPARSE_BUILD/g)?.length ?? 0
    // web.yml's build job, for its Chromium shards (docs/spec/quality.md, CI)
    assert.equal(sparse, name === 'web.yml' ? 1 : 0, name)
  }
  const web = readFileSync(new URL('web.yml', folder), 'utf8')
  assert.match(web, /GLADOFFICE_SPARSE_BUILD: '1'/)
  // nothing in it deploys or packages
  assert.doesNotMatch(web, /bun run deploy|tauri build|gh release|wrangler/)
  // the setup it shares runs no build with the variable either
  const setup = readFileSync(
    new URL('../../.github/actions/web-setup/action.yml', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(setup, /GLADOFFICE_SPARSE_BUILD/)
})

test('a converter piece that is missing or over 20 MiB fails the build check', () => {
  const list = 'convert/writer.0123456789ab/parts.json'
  const parts = {
    [list]: { wasm: ['wasm.0.a.gz', 'wasm.1.b.gz'], data: ['data.0.c.gz'], bytes: 3 },
  }
  const files = (size) => [
    { path: list, size: 100 },
    { path: 'convert/writer.0123456789ab/wasm.0.a.gz', size: 20 * 1024 * 1024 },
    { path: 'convert/writer.0123456789ab/wasm.1.b.gz', size },
    { path: 'convert/writer.0123456789ab/data.0.c.gz', size: 10 },
  ]
  assert.deepEqual(converterErrors(files(10), parts), [])
  assert.match(
    converterErrors(files(20 * 1024 * 1024 + 1), parts).join(),
    /wasm\.1\.b\.gz is over 20 MiB/,
  )
  assert.match(converterErrors(files(10).slice(0, 3), parts).join(), /missing piece data\.0\.c\.gz/)
  // a frame with nothing to load is a broken module
  assert.match(
    converterErrors([], { [list]: { wasm: [], data: [], bytes: 0 } }).join(),
    /no wasm or data/,
  )
})

test('template content in a chunk fails the build check', () => {
  // either build: with a template site, or serving dist/templates/ itself
  for (const templateSite of ['https://tmpl0.gladoffice.com/', null]) {
    const build = { ...report([]), templateSite }
    assert.deepEqual(checkModuleGraph(build), [])
    for (const id of [
      'packages/templates/templates/poster.json',
      'packages/templates/src/catalog/poster.json',
      'packages/templates/src/search/poster.json',
      'packages/templates/src/catalog-bundled.ts',
      '/repo/packages/templates/assets/img/sea.webp?url',
      '/repo/packages/templates/generated/translations/fr/a3.json',
      'C:\\repo\\packages\\templates\\src\\bundled.ts',
    ]) {
      build.modules = { ...report([]).modules, 'assets/poster.js': [id] }
      assert.match(checkModuleGraph(build).join(), /has template content/, id)
    }
  }
})

test('music library content in a chunk fails the build check', () => {
  for (const templateSite of ['https://tmpl0.gladoffice.com/', null]) {
    const build = { ...report([]), templateSite }
    for (const id of [
      'packages/music-library/library/catalog.json',
      '/repo/packages/music-library/library/pieces/lofi-01.gladmusic?raw',
      'C:\\repo\\packages\\music-library\\translations\\fr.json',
    ]) {
      build.modules = { ...report([]).modules, 'assets/library.js': [id] }
      assert.match(checkModuleGraph(build).join(), /has music library content/, id)
    }
    // the library's code is no content
    build.modules = {
      ...report([]).modules,
      'assets/library.js': ['/repo/packages/music-library/src/MusicLibrary.svelte'],
    }
    assert.deepEqual(checkModuleGraph(build), [])
  }
})

test('a build without the music library files fails the build check', () => {
  const files = [
    { path: 'catalog.json', size: 9, brotli: 1000 },
    { path: 'search.json', size: 9, brotli: 1000 },
    { path: 'pieces/a.gladmusic', size: 9 },
    { path: 'pieces/b.gladmusic', size: 9 },
  ]
  assert.deepEqual(musicLibraryErrors(files, ['a', 'b']), [])
  assert.match(musicLibraryErrors([], null).join(), /Missing the music library/)
  assert.match(musicLibraryErrors(files, ['a', 'b', 'c']).join(), /misses 1 piece files, such as c/)
  const over = [...files, { path: 'i18n/fr.json', size: 9, brotli: LIBRARY_BUDGETS.names + 1 }]
  assert.match(
    musicLibraryErrors(over, ['a', 'b']).join(),
    /music\/i18n\/fr\.json is .* over its budget/,
  )
})

test('a local build counts its templates, pictures and fonts folders as their own sites', () => {
  const files = (prefix, count) =>
    Array.from({ length: count }, (_, i) => ({ path: `${prefix}f${i}`, size: 1 }))
  const local = [...files('assets/', 5_000), ...files('templates/', 15_000)]
  local.push(...files('fonts/', 12_400))
  const own = ['templates/', 'fonts/']
  assert.deepEqual(siteLimitErrors(local, own), [])
  // pictures count for their own site, not for the templates folder around them
  const pictures = [...local, ...files('templates/', 4_000), ...files('templates/img/', 19_000)]
  assert.deepEqual(siteLimitErrors(pictures, ['templates/', 'templates/img/', 'fonts/']), [])
  assert.match(
    siteLimitErrors([...pictures, ...files('templates/img/x', 1_001)], ['templates/img/']).join(),
    /dist\/templates\/img \(img0\) has 20,001 files/,
  )
  // the pictures split over their picture sites as the deploy splits them (img<N>- names
  // and their thumbnails on site N), each under the limit, and an overflow is still found
  const two = [
    ...files('templates/img/', 15_000),
    ...files('templates/img/thumb/', 3_000),
    ...files('templates/img/img1-', 1_800),
    ...files('templates/img/thumb/img1-', 341),
  ]
  assert.deepEqual(siteLimitErrors(two, ['templates/img/']), [])
  assert.match(
    siteLimitErrors([...two, ...files('templates/img/img1-x', 17_860)], ['templates/img/']).join(),
    /dist\/templates\/img \(img1\) has 20,001 files/,
  )
  assert.match(
    siteLimitErrors(pictures, ['templates/', 'fonts/']).join(),
    /dist\/templates has 38,000/,
  )
  assert.match(
    siteLimitErrors([...local, ...files('fonts/x', 7_601)], own).join(),
    /dist\/fonts has 20,001 files/,
  )
  // the main site is held to its own ceiling, not the asset sites'
  assert.deepEqual(siteLimitErrors([...local, ...files('assets/x', 15_001)], own), [])
  assert.match(
    siteLimitErrors([...local, ...files('assets/x', 94_001)], own).join(),
    /^dist has 99,001 files/,
  )
  // a deploy build keeps nothing of the other sites: dist counts as it is
  assert.deepEqual(siteLimitErrors(local, []), [])
  assert.match(
    siteLimitErrors([...local, ...files('assets/x', 66_601)], []).join(),
    /^dist has 99,001 files/,
  )
})

test('font files in the main site fail a build with a font site', () => {
  const hosted = new Set(['0123456789abcdef.woff2'])
  const clean = [{ path: 'assets/index-Ab12Cd34.js' }, { path: 'assets/Carlito-Regular-x1.ttf' }]
  assert.deepEqual(fontsInSiteErrors(clean, hosted), [])
  assert.match(
    fontsInSiteErrors([...clean, { path: 'fonts/inter/faces.json' }], hosted).join(),
    /dist\/fonts\/inter\/faces\.json/,
  )
  assert.match(
    fontsInSiteErrors([{ path: 'assets/0123456789abcdef-Dk3l2Q_x.woff2' }], hosted).join(),
    /hosted font/,
  )
})

test('a TrueType file in a built @font-face rule fails the build check', () => {
  // docs/spec/quality.md, Budgets: browsers draw WOFF2; TrueType is for the PDF exports
  const woff2 =
    '@font-face{font-family:Carlito;src:local(Carlito),url(./Carlito-Regular-x1.woff2) format("woff2")}'
  const pictures = '.a{background:url(./picture.ttf.png)}'
  assert.deepEqual(trueTypeFaceErrors([{ path: 'assets/fonts-a.css', text: woff2 + pictures }]), [])
  const errors = trueTypeFaceErrors([
    { path: 'assets/fonts-a.css', text: woff2 },
    {
      path: 'assets/index-b.css',
      text: '@font-face{font-family:Calibri;src:local(Calibri),url(./Carlito-Regular-x1.ttf)}@font-face{font-family:X;src:url("x.otf?v=1") format("opentype")}',
    },
  ])
  assert.equal(errors.length, 2)
  assert.match(errors[0], /dist\/assets\/index-b\.css.*Carlito-Regular-x1\.ttf/)
  assert.match(errors[1], /x\.otf/)
})

test('a raster picture that is not WebP fails the build check, except app icons and share pictures', () => {
  // docs/spec/architecture.md, Pictures are WebP (owner decision, 2026-11-10)
  const files = [
    'favicon.ico',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-512.png',
    'og-image.png',
    'styles/preview/share/63b7f3e958c60be2.jpg',
    'share/63b7f3e958c60be2.jpg',
    'templates/img/b104-photo.webp',
    'styles/thumb/risograph.webp',
    'favicon.svg',
    'assets/icon-editor-Dcjl8pYL.png',
    'templates/img/photo.jpg',
    'styles/preview/en/hero.jpeg',
    'img/a.avif',
    'assets/spinner.gif',
  ].map((path) => ({ path, size: 1 }))
  assert.deepEqual(rasterFormatErrors('dist', files), [
    'dist/assets/icon-editor-Dcjl8pYL.png is a raster picture that is not WebP',
    'dist/templates/img/photo.jpg is a raster picture that is not WebP',
    'dist/styles/preview/en/hero.jpeg is a raster picture that is not WebP',
    'dist/img/a.avif is a raster picture that is not WebP',
    'dist/assets/spinner.gif is a raster picture that is not WebP',
  ])
})

test('font files in a chunk fail the build check', () => {
  const build = report([])
  for (const id of [
    '/repo/packages/fonts/hosted/inter/faces.json?url&no-inline',
    'packages/fonts/hosted/inter/0123456789abcdef.woff2?url',
    'C:\\repo\\packages\\fonts\\hosted\\inter\\OFL.txt?url',
  ]) {
    build.modules = { ...report([]).modules, 'assets/urls.js': [id] }
    assert.match(checkModuleGraph(build).join(), /has font file/, id)
  }
  // the catalogue is the one hosted file a build imports
  build.modules = { 'assets/hosted.js': ['/repo/packages/fonts/hosted/manifest.json'] }
  assert.deepEqual(checkModuleGraph(build), [])
})

test("the preload list records each editor file's size", () => {
  const disk = { 'assets/a.js': 10, 'assets/b.wasm': 20 }
  const sizeOf = (file) => disk[file]
  const preload = (sizes, opening = { sheets: ['assets/a.js'] }) => ({
    editors: { sheets: ['assets/a.js', 'assets/b.wasm'] },
    opening,
    sizes,
  })
  assert.deepEqual(preloadErrors(preload({ 'assets/a.js': 10, 'assets/b.wasm': 20 }), sizeOf), [])
  assert.match(
    preloadErrors(preload({ 'assets/a.js': 10, 'assets/b.wasm': 19 }), sizeOf).join(),
    /assets\/b\.wasm is 20 bytes, recorded as 19/,
  )
  assert.match(
    preloadErrors(preload({ 'assets/a.js': 10 }), sizeOf).join(),
    /assets\/b\.wasm is 20 bytes, recorded as undefined/,
  )
  // a missing file, and an opening file the prefetch does not list
  assert.match(
    preloadErrors(
      { editors: { sheets: ['assets/c.js'] }, opening: { sheets: ['assets/d.js'] }, sizes: {} },
      sizeOf,
    ).join(),
    /names missing assets\/c\.js.*opening of sheets names assets\/d\.js/,
  )
})

test("an editor's likely files are prefetched for offline use and not part of its opening", () => {
  const sizeOf = () => 1
  const preload = (likely) => ({
    editors: { docs: ['assets/a.js', 'assets/b.js'] },
    opening: { docs: ['assets/a.js'] },
    likely: { docs: likely },
    sizes: { 'assets/a.js': 1, 'assets/b.js': 1 },
  })
  assert.deepEqual(preloadErrors(preload(['assets/b.js']), sizeOf), [])
  assert.match(
    preloadErrors(preload(['assets/a.js', 'assets/c.js']), sizeOf).join(),
    /likely list of docs names assets\/a\.js, which its opening downloads.*likely list of docs names assets\/c\.js, which its prefetch does not list/,
  )
})

test("an editor's on-use files are prefetched for offline use and not part of its opening", () => {
  const sizeOf = () => 1
  const preload = (onUse) => ({
    editors: { docs: ['assets/a.js', 'assets/b.js'] },
    opening: { docs: ['assets/a.js'] },
    onUse: { docs: onUse },
    sizes: { 'assets/a.js': 1, 'assets/b.js': 1 },
  })
  assert.deepEqual(preloadErrors(preload(['assets/b.js']), sizeOf), [])
  assert.match(
    preloadErrors(preload(['assets/a.js', 'assets/c.js']), sizeOf).join(),
    /on-use list of docs names assets\/a\.js, which its opening downloads.*on-use list of docs names assets\/c\.js, which its prefetch does not list/,
  )
})

test('pictures in the template or main site fail a build with a picture site', () => {
  const tmpl = [{ path: 'poster-a.json' }, { path: 'catalog/poster.json' }, { path: '_headers' }]
  assert.deepEqual(picturesInSiteErrors('dist-tmpl', tmpl, 'img/'), [])
  assert.match(
    picturesInSiteErrors('dist-tmpl', [...tmpl, { path: 'img/sea.webp' }], 'img/').join(),
    /dist-tmpl\/img\/sea\.webp: pictures belong on the picture site/,
  )
  const main = [{ path: 'index.html' }, { path: 'templates/poster-a.json' }]
  assert.deepEqual(picturesInSiteErrors('dist', main, 'templates/img/'), [])
  assert.match(
    picturesInSiteErrors(
      'dist',
      [...main, { path: 'templates/img/sea.webp' }],
      'templates/img/',
    ).join(),
    /dist\/templates\/img\/sea\.webp/,
  )
})

test('picker chunks stay within their gzip budgets', () => {
  const build = (gzip) => ({
    initialJavaScript: [{ file: 'assets/index.js' }],
    sizes: [{ file: 'assets/stylepick-picker.js', gzip }],
    modules: {
      'assets/index.js': ['/repo/apps/web/src/main.ts'],
      'assets/stylepick-picker.js': ['/repo/packages/stylepick/src/picker/browse.ts'],
    },
  })
  assert.deepEqual(pickerErrors({ initialJavaScript: [], sizes: [], modules: {} }), [])
  assert.deepEqual(pickerErrors(build(PICKER_GZIP)), [])
  assert.match(
    pickerErrors(build(PICKER_GZIP + 1)).join(),
    /stylepick-picker\.js .*budget of 20 KB/,
  )
  // the data files: browse 80 KB, search 320 KB, style names 32 KB per language
  const files = (browse, search, names = PICKER_NAMES_GZIP) => [
    { path: 'abc/picker/browse-en.json', gzip: browse },
    { path: 'abc/picker/search-fr.json', gzip: search },
    { path: 'abc/picker/style-names-en.json', gzip: names },
    { path: 'abc/style/woodcut.json', gzip: 10 ** 9 },
  ]
  assert.deepEqual(pickerDataErrors(files(PICKER_BROWSE_GZIP, PICKER_SEARCH_GZIP)), [])
  assert.match(
    pickerDataErrors(files(1, 1, PICKER_NAMES_GZIP + 1)).join(),
    /style-names-en\.json .*style-names budget of 32 KB/,
  )
  assert.match(
    pickerDataErrors(files(1, 1).filter(({ path }) => !path.includes('style-names'))).join(),
    /Missing stylepick's picker data \(picker\/style-names-en\.json\)/,
  )
  assert.match(
    pickerDataErrors(files(PICKER_BROWSE_GZIP + 1, 1)).join(),
    /browse-en\.json .*browse budget of 80 KB/,
  )
  assert.match(
    pickerDataErrors(files(1, PICKER_SEARCH_GZIP + 1)).join(),
    /search-fr\.json .*search budget of 320 KB/,
  )
  assert.match(pickerDataErrors([]).join(), /Missing stylepick's picker data/)
})

test('stylepick and the picker dialog stay out of the shell and the catalogue index', () => {
  // the picker dialog and stylepick stay out of the initial shell and the catalogue index
  const shell = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    modules: {
      'assets/index.js': ['/repo/packages/stylepick/src/core/index.ts'],
      'assets/templates.js': [
        '/repo/packages/templates/src/index.json',
        '/repo/packages/artboard/src/stylepicker/StylePicker.svelte',
      ],
      // the gallery's previews are fine beside the index
      'assets/gallery.js': [
        '/repo/packages/templates/src/index.json',
        '/repo/packages/artboard/src/stylepicker/StylePreview.svelte',
      ],
    },
  }
  const errors = pickerErrors(shell).join('\n')
  assert.match(errors, /entered the initial shell: .*stylepick\/src\/core/)
  assert.match(errors, /catalogue index's chunk: .*StylePicker\.svelte/)
  assert.doesNotMatch(errors, /StylePreview/)
})

test('picture index shards stay within their gzip budget', () => {
  const files = (gzip) => [
    { path: 'index.json', gzip: 8000 },
    { path: 'photo.json', gzip },
  ]
  assert.deepEqual(pictureIndexErrors(files(PICTURE_INDEX_GZIP)), [])
  assert.match(
    pictureIndexErrors(files(PICTURE_INDEX_GZIP + 1)).join(),
    /library\/photo\.json .*budget of 48 KB/,
  )
  assert.match(pictureIndexErrors([]).join(), /Missing the picture index/)
})

test('the picture index lists its parts, extra shards and sentence files, each within the budget', () => {
  const head = { parts: [['photo', 'photo-2'], ['other']], extra: ['extra-1'] }
  const files = [
    'index.json',
    'names.en.json',
    ...['photo', 'photo-2', 'other', 'extra-1'].flatMap((s) => [`${s}.json`, `${s}.text.json`]),
  ]
  const all = files.map((path) => ({ path, gzip: 1000 }))
  assert.deepEqual(pictureIndexErrors(all, head), [])
  const errors = pictureIndexErrors(
    all.filter(({ path }) => path !== 'extra-1.text.json' && path !== 'photo-2.json'),
    head,
  )
  assert.deepEqual(errors, [
    'Missing library/photo-2.json, which library/index.json lists',
    'Missing library/extra-1.text.json, which library/index.json lists',
  ])
  const over = all.map((f) =>
    f.path === 'extra-1.text.json' ? { ...f, gzip: PICTURE_INDEX_GZIP + 1 } : f,
  )
  assert.match(
    pictureIndexErrors(over, head).join(),
    /library\/extra-1\.text\.json .*budget of 48 KB/,
  )
})

test('the picture library stays out of the shell and the catalogue index', () => {
  const report = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    modules: {
      'assets/index.js': ['/repo/packages/templates/src/picture-rank.ts'],
      'assets/templates.js': [
        '/repo/packages/templates/src/index.json',
        'C:\\repo\\packages\\templates\\src\\picture-library.ts',
      ],
      'assets/picture-library.js': ['/repo/packages/templates/src/picture-library.ts'],
    },
  }
  const errors = pictureLibraryErrors(report).join('\n')
  assert.match(errors, /initial shell: .*picture-rank/)
  assert.match(errors, /catalogue index's chunk: .*picture-library/)
  assert.equal(
    pictureLibraryErrors({ ...report, modules: { x: report.modules['assets/picture-library.js'] } })
      .length,
    0,
  )
})

test('the engine chunk is one file shared with the preview worker, within its gzip budget', () => {
  const build = (gzip, worker = false) => ({
    sizes: [{ file: 'assets/engine.js', raw: gzip * 4, gzip, brotli: gzip }],
    modules: {
      'assets/index.js': ['/repo/apps/web/src/main.ts'],
      'assets/engine.js': [
        '/repo/apps/web/src/stylepick-engine.ts',
        'C:\\repo\\packages\\stylepick\\src\\engine\\apply.ts',
      ],
      ...(worker
        ? { 'worker:assets/previews.js': ['/repo/packages/stylepick/src/engine/index.ts'] }
        : {}),
    },
  })
  assert.deepEqual(engineChecks({ sizes: [], modules: {} }), { errors: [], sizes: [] })
  const within = engineChecks(build(ENGINE_GZIP))
  assert.deepEqual(within.errors, [])
  assert.equal(within.sizes[0].file, 'assets/engine.js')
  assert.match(
    engineChecks(build(ENGINE_GZIP + 1)).errors.join(),
    /assets\/engine\.js .*budget of 42 KB/,
  )
  // a worker with its own copy is an error
  assert.match(engineChecks(build(1, true)).errors.join(), /worker:assets\/previews\.js bundles/)
  // Start blank (engine/blank.ts) may be one chunk of its own beside the entry, within budget
  const withBlank = (extra = {}) => {
    const report = build(1)
    report.sizes.push({ file: 'assets/blank.js', raw: 4, gzip: 1, brotli: 1 })
    report.modules['assets/blank.js'] = ['/repo/packages/stylepick/src/engine/blank.ts']
    Object.assign(report.modules, extra)
    return report
  }
  assert.deepEqual(engineChecks(withBlank()).errors, [])
  assert.equal(engineChecks(withBlank()).sizes.length, 2)
  // any other split of the engine is an error
  assert.match(
    engineChecks(
      withBlank({ 'assets/other.js': ['/repo/packages/stylepick/src/engine/scheme.ts'] }),
    ).errors.join(),
    /stylepick's engine is in 2 chunks besides Start blank/,
  )
})

test('prompt chunks stay within their gzip budget', () => {
  const build = (gzip, initial = false) => ({
    initialJavaScript: initial ? [{ file: 'assets/stylepick-prompt.js' }] : [],
    sizes: [{ file: 'assets/stylepick-prompt.js', gzip }],
    modules: { 'assets/stylepick-prompt.js': ['/repo/packages/stylepick/src/prompt/index.ts'] },
  })
  const registry = readFileSync(
    new URL('../../packages/stylepick/src/prompt/index.ts', import.meta.url),
    'utf8',
  )
  const languages = [...registry.matchAll(/import\('\.\/(strings-[^']+)'\)/g)].map((m) => m[1])
  assert.equal(languages.length, 20)
  for (const module of ['index', ...languages]) {
    const languageBuild = (gzip) => ({
      ...build(gzip),
      modules: {
        'assets/stylepick-prompt.js': [`/repo/packages/stylepick/src/prompt/${module}.ts`],
      },
    })
    assert.deepEqual(pickerErrors(languageBuild(PROMPT_GZIP)), [], module)
    assert.match(
      pickerErrors(languageBuild(PROMPT_GZIP + 1)).join(),
      /prompt.*budget of 20 KB/,
      module,
    )
  }
  assert.match(pickerErrors(build(1, true)).join(), /entered the initial shell/)
})

test("each category's template data stays within its Brotli budget", () => {
  const { catalogue, search, shard } = CATALOGUE_BUDGETS
  const files = (over = {}) =>
    [
      'catalog/poster.json',
      'catalog/poster.ja.json',
      'catalog/presentation.json',
      'search/poster.json',
      'search/presentation.json',
      'search/lexicon.zh.0.json',
      'search/lexicon.th.1.json',
      'search/looks.en.json',
    ].map((path) => ({ path, brotli: (over[path] ?? 0) + 1000, gzip: 2000 }))
  assert.deepEqual(templateDataErrors(files()), [])
  // each file has its own ceiling: a category may use all of it, whatever the others use
  assert.deepEqual(
    templateDataErrors(
      files({
        'search/poster.json': search - 1001,
        'search/presentation.json': search - 1001,
        'catalog/presentation.json': catalogue - 1001,
      }),
    ),
    [],
  )
  assert.match(
    templateDataErrors(files({ 'search/presentation.json': search })).join(),
    /search\/presentation\.json is .* over its budget of 1024 KiB/,
  )
  assert.match(
    templateDataErrors(files({ 'catalog/poster.ja.json': catalogue })).join(),
    /catalog\/poster\.ja\.json .* 500 KiB/,
  )
  assert.match(
    templateDataErrors(files({ 'search/lexicon.zh.0.json': shard - 1000 })).join(),
    /lexicon\.zh\.0\.json .* 128 KiB/,
  )
  assert.match(
    templateDataErrors(files({ 'search/lexicon.th.1.json': shard })).join(),
    /lexicon\.th\.1\.json .* 128 KiB/,
  )
  assert.match(templateDataErrors([]).join(), /Missing the template catalogue/)
})

test('the sizes of All are the sums of its categories', () => {
  const sizes = templateDataSizes([
    { path: 'catalog/poster.json', brotli: 10, gzip: 20 },
    { path: 'catalog/poster.ja.json', brotli: 1, gzip: 2 },
    { path: 'catalog/menu.json', brotli: 30, gzip: 40 },
    { path: 'search/poster.json', brotli: 100, gzip: 200 },
    { path: 'search/menu.json', brotli: 300, gzip: 400 },
    { path: 'search/lexicon.zh.0.json', brotli: 50, gzip: 60 },
  ])
  assert.deepEqual(sizes.categories, [
    { category: 'menu', catalogue: { brotli: 30, gzip: 40 }, search: { brotli: 300, gzip: 400 } },
    { category: 'poster', catalogue: { brotli: 10, gzip: 20 }, search: { brotli: 100, gzip: 200 } },
  ])
  assert.deepEqual(sizes.all, {
    catalogue: { brotli: 40, gzip: 60 },
    search: { brotli: 400, gzip: 600 },
  })
  assert.deepEqual(sizes.shards, { count: 1, brotli: 50, largest: 50 })
})

test("each Worker's folder is held to 99,000 files on its own, never combined", () => {
  const files = (prefix, count) =>
    Array.from({ length: count }, (_, i) => ({ path: `${prefix}f${i}`, size: 1 }))
  const headers = '/*\n  X-Content-Type-Options: nosniff\n'
  // today's sizes (2026-11-13): together over 100,000, each well within its own Worker
  const app = files('assets/', 72_408)
  const styles = files('styles/', 48_766)
  const knowledge = files('apps/', 6_220)
  assert.deepEqual(workerSiteErrors('dist', app, headers), [])
  assert.deepEqual(workerSiteErrors('dist-styles', styles, headers), [])
  assert.deepEqual(workerSiteErrors('dist-knowledge', knowledge, headers), [])
  assert.match(
    workerSiteErrors('dist-styles', [...styles, ...files('styles/x', 50_235)], headers).join(),
    /^dist-styles has 99,001 files, over 99,000/,
  )
  assert.match(
    workerSiteErrors('dist-knowledge', files('apps/', 99_001), headers).join(),
    /^dist-knowledge has 99,001 files/,
  )
  // each folder's own header file within the host's limits
  const many = Array.from({ length: 101 }, (_, n) => `/r${n}\n  X-A: b\n`).join('')
  assert.match(
    workerSiteErrors('dist-knowledge', knowledge, many).join(),
    /dist-knowledge\/_headers has 101 rules, over 100/,
  )
  // a file at an address another Worker answers
  assert.match(
    workerSiteErrors('dist', app, headers, [], (paths) => paths.slice(0, 2)).join(),
    /^dist holds 2 files at addresses another Worker's routes answer, e\.g\. assets\/f0, assets\/f1\.$/,
  )
})

test('a style site without its thumbnail and preview sites counts those folders as their own sites', () => {
  const files = (prefix, count) =>
    Array.from({ length: count }, (_, i) => ({ path: `${prefix}f${i}`, size: 1 }))
  const pages = files('styles/', 12_000)
  const thumbs = files('styles/thumb/', 10_700)
  const previews = files('styles/preview/en/', 7_800)
  const local = [...pages, ...thumbs, ...previews]
  assert.deepEqual(siteLimitErrors(local, styleSiteOwnFolders, 'dist-styles'), [])
  // without them, the style Worker would hold every thumbnail and preview
  assert.match(
    siteLimitErrors([...local, ...files('styles/y', 68_501)], [], 'dist-styles').join(),
    /^dist-styles has 99,001 files/,
  )
  // each folder is still held to the host's limit, and so are the pages in their Worker
  assert.match(
    siteLimitErrors(
      [...local, ...files('styles/thumb/x', 9_301)],
      styleSiteOwnFolders,
      'dist-styles',
    ).join(),
    /dist-styles\/styles\/thumb has 20,001 files/,
  )
  assert.match(
    siteLimitErrors(
      [...local, ...files('styles/preview/x', 12_201)],
      styleSiteOwnFolders,
      'dist-styles',
    ).join(),
    /dist-styles\/styles\/preview has 20,001 files/,
  )
  assert.match(
    siteLimitErrors(
      [...local, ...files('styles/x', 87_001)],
      styleSiteOwnFolders,
      'dist-styles',
    ).join(),
    /^dist-styles has 99,001 files/,
  )
})

test("every family's font.css and face zips are on the font site, with URLs under it", async () => {
  const { mkdirSync, mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-font-css-'))
  /** a fonts folder with Inter's stylesheet, its files under `base`, and these zips */
  const folder = (name, base, zips = []) => {
    const dir = join(root, name)
    mkdirSync(join(dir, 'inter'), { recursive: true })
    writeFileSync(join(dir, 'manifest.json'), '{"families":{"Inter":{"slug":"inter"}}}')
    writeFileSync(
      join(dir, 'inter', 'faces.json'),
      JSON.stringify({
        ranges: [],
        faces: [
          { weight: [100, 900], file: 'a.woff2' },
          { weight: [400, 400], italic: true, file: 'b.woff2' },
        ],
      }),
    )
    writeFileSync(
      join(dir, 'inter', 'font.css'),
      `@font-face{font-family:"Inter";src:url("${base}0123456789abcdef.woff2") format("woff2");}`,
    )
    for (const zip of zips) writeFileSync(join(dir, 'inter', zip), 'PK')
    return dir
  }
  const base = 'https://font0.gladoffice.com/'
  const both = ['inter-100-900.zip', 'inter-400-italic.zip']
  const site = folder('dist-font', `${base}inter/`, both)
  assert.deepEqual(fontStylesheetErrors('dist-font', site, base), [])
  // a font site built for another address, or without its downloads
  assert.match(
    fontStylesheetErrors('dist-font', site, 'https://font1.gladoffice.com/').join(),
    /is not under https:\/\/font1/,
  )
  assert.match(
    fontStylesheetErrors('dist-font', folder('bare', `${base}inter/`), base).join(),
    /inter-100-900\.zip is missing/,
  )
  assert.deepEqual(
    fontStylesheetErrors('dist-font', folder('one', `${base}inter/`, both.slice(0, 1)), base),
    ['dist-font/inter/inter-400-italic.zip is missing (Inter)'],
  )
  // one zip for the whole family is too big for a CJK family
  assert.match(
    fontStylesheetErrors(
      'dist-font',
      folder('family', `${base}inter/`, [...both, 'inter.zip']),
      base,
    ).join(),
    /inter\.zip: downloads are per face/,
  )
  // the main site's folder: relative URLs only
  assert.deepEqual(fontStylesheetErrors('dist/fonts', folder('fonts', '')), [])
  assert.match(fontStylesheetErrors('dist/fonts', site).join(), /not relative/)
})

test("the picture formats stay out of the picture editor's first open", () => {
  const report = {
    modules: {
      'assets/picture.js': ['/r/packages/image-editor/src/codec.ts'],
      'assets/tiff.js': [
        '/r/packages/image-editor/src/formats/tiff.ts',
        '/r/node_modules/utif2/UTIF.js',
      ],
      'worker:assets/avif.worker.js': ['/r/packages/image-editor/src/formats/avif.worker.ts'],
      'assets/gif-frames.js': [
        '/r/packages/image-editor/src/formats/gif-frames.ts',
        '/r/node_modules/gifuct-js/lib/index.js',
      ],
      'assets/pdfium.js': ['/r/node_modules/@embedpdf/pdfium/dist/index.browser.js'],
    },
    sizes: [
      { file: 'assets/tiff.js', brotli: 9000 },
      { file: 'assets/avif.worker.js', brotli: 4000 },
      { file: 'assets/avif_enc-x.wasm', brotli: 1_000_000 },
      { file: 'assets/gif-frames.js', brotli: 3000 },
    ],
    initialJavaScript: [],
    firstOpen: { image: ['assets/picture.js'] },
  }
  const ok = pictureFormatChecks(report)
  assert.deepEqual(ok.errors, [])
  assert.deepEqual(ok.sizes, { tiff: 9000, avif: 4000, 'avif wasm': 1_000_000, 'gif-frames': 3000 })
  report.firstOpen.image.push('assets/tiff.js')
  assert.match(pictureFormatChecks(report).errors.join(), /first open: .*formats\/tiff\.ts/)
  // the GIF frame reader and the PDF renderer are formats too
  report.firstOpen.image.push('assets/gif-frames.js')
  report.initialJavaScript.push({ file: 'assets/pdfium.js' })
  const errors = pictureFormatChecks(report).errors.join()
  assert.match(errors, /first open: .*formats\/gif-frames\.ts/)
  assert.match(errors, /initial shell: .*@embedpdf\/pdfium/)
})

test("the library browser stays out of the picture editor's first open", () => {
  const report = {
    modules: {
      'assets/picture.js': [
        '/r/packages/image-editor/src/ImageEditor.svelte',
        '/r/packages/image-editor/src/packs/library.ts',
      ],
      'assets/browser.js': ['/r/packages/image-editor/src/library/LibraryBrowser.svelte'],
      'assets/picture-library.js': [
        '/r/packages/templates/src/picture-library.ts',
        '/r/packages/templates/src/picture-rank.ts',
      ],
    },
    firstOpen: { image: ['assets/picture.js'] },
  }
  assert.deepEqual(pictureLazyErrors(report), [])
  for (const file of ['assets/browser.js', 'assets/picture-library.js']) {
    const errors = pictureLazyErrors({
      ...report,
      firstOpen: { image: ['assets/picture.js', file] },
    })
    assert.ok(errors.length >= 1)
    assert.match(
      errors.join(),
      /first open: .*(library\/LibraryBrowser\.svelte|picture-library\.ts)/,
    )
  }
})

test("the agent surface stays out of the picture editor's first open", () => {
  const report = {
    modules: {
      // the small loader is in the first open: it makes the surface on the assistant's first call
      'assets/picture.js': [
        '/r/packages/image-editor/src/shell.svelte.ts',
        '/r/packages/image-editor/src/agent/lazy.ts',
      ],
      'assets/surface.js': [
        '/r/packages/image-editor/src/agent/surface.ts',
        '/r/packages/image-editor/src/agent/catalog.ts',
        '/r/packages/image-editor/src/agent/apply.ts',
      ],
    },
    firstOpen: { image: ['assets/picture.js'] },
  }
  assert.deepEqual(pictureLazyErrors(report), [])
  const errors = pictureLazyErrors({
    ...report,
    firstOpen: { image: ['assets/picture.js', 'assets/surface.js'] },
  })
  assert.equal(errors.length, 3)
  assert.match(errors.join(), /first open: .*agent\/surface\.ts/)
})

test("the adjustments, the magnetic lasso and the shortcuts list stay out of the picture editor's first open", () => {
  const report = {
    modules: {
      'assets/picture.js': [
        '/r/packages/image-editor/src/ImageEditor.svelte',
        '/r/packages/image-editor/src/keys.ts',
      ],
      'assets/curves.js': ['/r/packages/image-editor/src/adjust/curves.ts'],
      'assets/magnetic.js': ['/r/packages/image-editor/src/tools/magnetic.ts'],
      'assets/shortcuts.js': ['/r/packages/image-editor/src/ShortcutsDialog.svelte'],
    },
    firstOpen: { image: ['assets/picture.js'] },
  }
  assert.deepEqual(pictureLazyErrors(report), [])
  // before those modules exist, nothing is found
  assert.deepEqual(
    pictureLazyErrors({
      modules: { 'assets/picture.js': [] },
      firstOpen: { image: ['assets/picture.js'] },
    }),
    [],
  )
  for (const file of ['assets/curves.js', 'assets/magnetic.js', 'assets/shortcuts.js']) {
    const errors = pictureLazyErrors({
      ...report,
      firstOpen: { image: ['assets/picture.js', file] },
    })
    assert.equal(errors.length, 1)
    assert.match(
      errors[0],
      /first open: .*(adjust\/curves\.ts|magnetic\.ts|ShortcutsDialog\.svelte)/,
    )
  }
})

// docs/spec/viewers.md, Budgets
const viewerReport = () => ({
  modules: {
    'assets/index.js': ['/r/apps/web/src/main.ts'],
    'assets/docs.js': ['/r/apps/docs/src/web/mount.ts'],
    'assets/epub-export.js': [
      '/r/packages/ebook/src/html-epub.ts',
      '/r/packages/ebook/src/epub-write.ts',
    ],
    'assets/kit.js': ['/r/packages/viewer-kit/src/frame.svelte.ts'],
    'assets/ebook.js': [
      '/r/packages/ebook/src/index.ts',
      '/r/packages/ebook/src/vendor/foliate-js/view.js',
    ],
    'assets/kf8.js': ['/r/packages/ebook/src/kf8-write.ts'],
    'assets/archive.js': ['/r/packages/viewer-archive/src/index.ts'],
    'assets/7z.js': [
      '/r/packages/viewer-archive/src/sevenzip.ts',
      '/r/packages/viewer-archive/src/lzma.ts',
    ],
    'assets/model.js': [
      '/r/packages/viewer-model/src/index.ts',
      '/r/packages/scene3d-core/src/io/load.ts',
      '/r/packages/scene3d-core/src/view/scene-view.ts',
      '/r/node_modules/three/src/Three.Core.js',
    ],
    'assets/stl.js': ['/r/node_modules/three/examples/jsm/exporters/STLExporter.js'],
    'assets/scene3d-doc.js': ['/r/packages/scene3d-core/src/doc/doc.ts'],
    'assets/gizmo.js': [
      '/r/packages/scene3d-core/src/view/gizmo.ts',
      '/r/node_modules/three/examples/jsm/controls/TransformControls.js',
    ],
    'assets/video.js': ['/r/packages/viewer-video/src/index.ts'],
    'assets/mux.js': [
      '/r/packages/viewer-video/src/encode.ts',
      '/r/node_modules/mediabunny/dist/index.js',
    ],
    'assets/audio.js': ['/r/apps/audio/src/index.ts', '/r/packages/audio-core/src/wav.ts'],
    'assets/mp3.js': ['/r/packages/audio-core/src/encoders/mp3.ts'],
    'assets/audio-agent.js': ['/r/apps/audio/src/agent/surface.ts'],
    'assets/pdf-lib.js': ['/r/node_modules/pdf-lib/es/index.js'],
    'assets/three.js': [
      '/r/node_modules/three/src/Three.Core.js',
      '/r/packages/scene3d-core/src/view/scene-view.ts',
      '/r/packages/scene3d-core/src/io/load.ts',
    ],
    'assets/scene3d.js': [
      '/r/apps/scene3d/src/index.ts',
      '/r/packages/scene3d-core/src/doc/index.ts',
      '/r/packages/scene3d-core/src/recipe/index.ts',
    ],
    'assets/csg.js': ['/r/node_modules/three-bvh-csg/src/index.js'],
    'assets/obj.js': ['/r/node_modules/three/examples/jsm/exporters/OBJExporter.js'],
    'assets/library.js': [
      '/r/apps/scene3d/src/library/browser.ts',
      '/r/packages/model-library/catalogue.json',
    ],
    'assets/render.js': [
      '/r/apps/scene3d/src/render/dialog.ts',
      '/r/packages/scene3d-core/src/render/index.ts',
    ],
    'assets/gallery.js': ['/r/packages/scene3d-core/src/recipe/gallery/table.json'],
    'assets/viewer-agent.js': ['/r/packages/viewer-kit/src/agent.ts'],
    'assets/archive-reader.js': ['/r/packages/viewer-archive/src/reader.ts'],
    'assets/ebook-reader.js': ['/r/packages/ebook/src/reader.ts'],
    'assets/timeline.js': [
      '/r/apps/scene3d/src/timeline/index.ts',
      '/r/packages/scene3d-core/src/anim/player.ts',
    ],
    'assets/anim.js': ['/r/packages/scene3d-core/src/anim/index.ts'],
    'assets/video3d.js': ['/r/apps/scene3d/src/video/dialog.ts'],
    'assets/editmode.js': ['/r/apps/scene3d/src/editmode/index.ts'],
    'assets/mesh.js': ['/r/packages/scene3d-core/src/mesh/edit.ts'],
    'assets/agent.js': ['/r/packages/scene3d-core/src/agent/surface.ts'],
    'assets/anim-model.js': ['/r/packages/scene3d-core/src/anim/model.ts'],
    'assets/video-export.js': [
      '/r/apps/scene3d/src/video/dialog.ts',
      '/r/packages/viewer-video/src/formats.ts',
    ],
    'assets/gifenc.js': [
      '/r/packages/viewer-video/src/gif.ts',
      '/r/node_modules/gifenc/dist/gifenc.esm.js',
    ],
    'assets/sanitize.js': [
      '/r/packages/viewer-email/src/message.ts',
      '/r/packages/viewer-email/src/sanitize.ts',
    ],
    'assets/lezer.js': ['/r/node_modules/@lezer/highlight/dist/index.js'],
    // the Beta viewers (viewers.md, Budgets)
    'assets/paged.js': [
      '/r/packages/viewer-paged/src/index.ts',
      '/r/packages/viewer-paged/src/paged.ts',
      '/r/packages/viewer-paged/src/PagedView.svelte',
    ],
    'assets/cad.js': ['/r/packages/viewer-cad/src/index.ts', '/r/packages/viewer-cad/src/svg.ts'],
    'assets/djvu.js': [
      '/r/packages/viewer-paged/src/djvu.ts',
      '/r/packages/viewer-paged/src/djvu-server.ts',
    ],
    'assets/djvu-worker.js': [
      '/r/packages/viewer-paged/src/djvu-worker.ts',
      '/r/packages/viewer-paged/src/djvu-decoder.ts',
      '/r/packages/djvu/src/document.ts',
    ],
    'assets/xps.js': [
      '/r/packages/viewer-paged/src/xps/document.ts',
      '/r/packages/viewer-paged/src/xps/package.ts',
    ],
    'assets/paged-convert.js': [
      '/r/packages/viewer-paged/src/convert.ts',
      '/r/packages/viewer-paged/src/png.ts',
    ],
    'assets/paged-reader.js': ['/r/packages/viewer-paged/src/reader.ts'],
    'assets/cad-png.js': ['/r/packages/viewer-cad/src/png.ts'],
    'assets/cad-pdf.js': ['/r/packages/viewer-cad/src/pdf.ts'],
    'assets/cad-reader.js': ['/r/packages/viewer-cad/src/reader.ts'],
  },
  sizes: [
    { file: 'assets/kit.js', brotli: 8 * 1024 },
    { file: 'assets/ebook.js', brotli: 200 * 1024 },
    { file: 'assets/archive.js', brotli: 30 * 1024 },
    { file: 'assets/model.js', brotli: 240 * 1024 },
    { file: 'assets/video.js', brotli: 20 * 1024 },
    { file: 'assets/audio.js', brotli: 140 * 1024 },
    { file: 'assets/three.js', brotli: 150 * 1024 },
    { file: 'assets/scene3d.js', brotli: 30 * 1024 },
    { file: 'assets/paged.js', brotli: 12 * 1024 },
    { file: 'assets/cad.js', brotli: 14 * 1024 },
  ],
  initialJavaScript: [{ file: 'assets/index.js' }],
  firstOpen: {
    docs: ['assets/docs.js'],
    ebook: ['assets/kit.js', 'assets/ebook.js'],
    archive: ['assets/kit.js', 'assets/archive.js'],
    model: ['assets/kit.js', 'assets/model.js'],
    video: ['assets/kit.js', 'assets/video.js'],
    audio: ['assets/audio.js'],
    scene3d: ['assets/three.js', 'assets/scene3d.js'],
    paged: ['assets/kit.js', 'assets/paged.js'],
    cad: ['assets/kit.js', 'assets/cad.js'],
  },
})

test('the viewers and Audio stay out of the shell and every other first open', () => {
  const report = viewerReport()
  const ok = viewerChecks(report)
  assert.deepEqual(ok.errors, [])
  assert.deepEqual(ok.sizes, {
    ebook: 200 * 1024,
    archive: 30 * 1024,
    model: 240 * 1024,
    video: 20 * 1024,
    audio: 140 * 1024,
    scene3d: 180 * 1024,
    paged: 12 * 1024,
    cad: 14 * 1024,
  })
  // the EPUB export Docs and Code & Text load on use is never in their first open
  for (const [kind, file, found] of [
    ['initial', 'assets/archive.js', /initial shell: .*viewer-archive/],
    ['docs', 'assets/epub-export.js', /docs's first open: .*html-epub\.ts/],
    ['docs', 'assets/kit.js', /docs's first open: .*viewer-kit/],
    ['video', 'assets/model.js', /video's first open: .*viewer-model/],
    ['ebook', 'assets/audio.js', /ebook's first open: .*apps\/audio/],
    // the 3D editor shares only three.js and core's ./io and ./view (scene3d.md, Budgets)
    ['initial', 'assets/scene3d.js', /initial shell: .*apps\/scene3d/],
    ['initial', 'assets/three.js', /initial shell: .*three/],
    ['docs', 'assets/three.js', /docs's first open: .*three/],
    ['model', 'assets/scene3d.js', /model's first open: .*scene3d-core\/src\/doc/],
    ['scene3d', 'assets/kit.js', /scene3d's first open: .*viewer-kit/],
    ['scene3d', 'assets/model.js', /scene3d's first open: .*viewer-model/],
    ['initial', 'assets/paged.js', /initial shell: .*viewer-paged/],
    ['initial', 'assets/cad.js', /initial shell: .*viewer-cad/],
    ['docs', 'assets/djvu-worker.js', /docs's first open: .*packages\/djvu/],
    ['paged', 'assets/cad.js', /paged's first open: .*viewer-cad/],
    ['cad', 'assets/paged.js', /cad's first open: .*viewer-paged/],
  ]) {
    const broken = viewerReport()
    if (kind === 'initial') broken.initialJavaScript.push({ file })
    else broken.firstOpen[kind].push(file)
    assert.match(viewerChecks(broken).errors.join('\n'), found, `${file} in ${kind}`)
  }
})

test("the 3D editor's timeline, video, library, edit mode, render, player, agent, mesh and CSG stay out of its first open", () => {
  for (const [file, found] of [
    ['assets/timeline.js', /apps\/scene3d\/src\/timeline\//],
    ['assets/anim.js', /scene3d-core\/src\/anim\/index\.ts/],
    ['assets/video3d.js', /apps\/scene3d\/src\/video\//],
    ['assets/editmode.js', /apps\/scene3d\/src\/editmode\//],
    ['assets/mesh.js', /scene3d-core\/src\/mesh\//],
    ['assets/agent.js', /scene3d-core\/src\/agent\//],
    ['assets/library.js', /apps\/scene3d\/src\/library\//],
    ['assets/render.js', /scene3d-core\/src\/render\//],
    ['assets/csg.js', /three-bvh-csg/],
  ]) {
    const broken = viewerReport()
    broken.firstOpen.scene3d.push(file)
    assert.match(
      viewerChecks(broken).errors.join('\n'),
      new RegExp(`loaded on use entered scene3d's first open: .*${found.source}`),
      file,
    )
  }
  // the document's own animation model loads with it
  const ok = viewerReport()
  ok.firstOpen.scene3d.push('assets/anim-model.js')
  assert.deepEqual(viewerChecks(ok).errors, [])
  // and none of it in the 3D viewer's first open
  for (const file of ['assets/timeline.js', 'assets/agent.js', 'assets/mesh.js']) {
    const broken = viewerReport()
    broken.firstOpen.model.push(file)
    assert.match(viewerChecks(broken).errors.join('\n'), /model's first open/, file)
  }
})

test("a viewer's lazy parts stay out of its first open", () => {
  for (const [kind, file, found] of [
    ['archive', 'assets/7z.js', /sevenzip\.ts/],
    ['ebook', 'assets/kf8.js', /kf8-write\.ts/],
    ['ebook', 'assets/epub-export.js', /epub-write\.ts/],
    ['model', 'assets/stl.js', /exporters\/STLExporter/],
    ['model', 'assets/scene3d-doc.js', /scene3d-core\/src\/doc\//],
    ['model', 'assets/gizmo.js', /view\/gizmo\.ts/],
    ['video', 'assets/mux.js', /mediabunny/],
    ['audio', 'assets/mp3.js', /encoders\/mp3\.ts/],
    ['audio', 'assets/audio-agent.js', /agent\/surface\.ts/],
    ['archive', 'assets/pdf-lib.js', /pdf-lib/],
    ['scene3d', 'assets/csg.js', /three-bvh-csg/],
    ['scene3d', 'assets/obj.js', /exporters\/OBJExporter/],
    ['scene3d', 'assets/library.js', /library\/browser\.ts/],
    ['scene3d', 'assets/render.js', /render\/dialog\.ts/],
    ['scene3d', 'assets/gallery.js', /recipe\/gallery\//],
    // the agent surface and the readers load with the first agent call (viewers.md, AI)
    ['video', 'assets/viewer-agent.js', /viewer-kit\/src\/agent\.ts/],
    ['archive', 'assets/archive-reader.js', /viewer-archive\/src\/reader\.ts/],
    ['ebook', 'assets/ebook-reader.js', /ebook\/src\/reader\.ts/],
    ['scene3d', 'assets/video-export.js', /video\/dialog\.ts/],
    ['scene3d', 'assets/mux.js', /mediabunny/],
    ['scene3d', 'assets/gifenc.js', /viewer-video\/src\/gif\.ts/],
    // the sanitizer only for an HTML body, the highlighter only with a parser
    ['email', 'assets/sanitize.js', /viewer-email\/src\/sanitize\.ts/],
    ['notebook', 'assets/lezer.js', /@lezer\/highlight/],
    // DjVu & XPS: each format's reader on its open, the writers on Save As (viewers.md, Budgets)
    ['paged', 'assets/djvu.js', /viewer-paged\/src\/djvu\.ts/],
    ['paged', 'assets/djvu-worker.js', /djvu-worker\.ts/],
    ['paged', 'assets/djvu-worker.js', /packages\/djvu\/src\/document\.ts/],
    ['paged', 'assets/xps.js', /viewer-paged\/src\/xps\//],
    ['paged', 'assets/paged-convert.js', /viewer-paged\/src\/convert\.ts/],
    ['paged', 'assets/paged-reader.js', /viewer-paged\/src\/reader\.ts/],
    ['paged', 'assets/pdf-lib.js', /pdf-lib/],
    // CAD drawing: the PNG and PDF writers on Save As, the reader with the agent
    ['cad', 'assets/cad-png.js', /viewer-cad\/src\/png\.ts/],
    ['cad', 'assets/cad-pdf.js', /viewer-cad\/src\/pdf\.ts/],
    ['cad', 'assets/cad-reader.js', /viewer-cad\/src\/reader\.ts/],
  ]) {
    const broken = viewerReport()
    ;(broken.firstOpen[kind] ??= ['assets/kit.js']).push(file)
    assert.match(
      viewerChecks(broken).errors.join('\n'),
      new RegExp(`loaded on use entered ${kind}'s first open: .*${found.source}`),
      `${file} in ${kind}`,
    )
  }
})

test('the glTF decoders stay out of every first open and the shell', () => {
  const decoders = () => {
    const report = viewerReport()
    report.modules['assets/decoders.js'] = ['/r/packages/scene3d-core/src/io/decoders.ts']
    report.modules['assets/DRACOLoader.js'] = [
      '/r/node_modules/three/examples/jsm/loaders/DRACOLoader.js',
    ]
    report.modules['assets/KTX2Loader.js'] = [
      '/r/node_modules/three/examples/jsm/loaders/KTX2Loader.js',
      '/r/node_modules/three/examples/jsm/libs/zstddec.module.js',
    ]
    report.modules['assets/meshopt_decoder.module.js'] = [
      '/r/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js',
    ]
    return report
  }
  // loaded on use: nowhere in a first open
  assert.deepEqual(decoderErrors(decoders()), [])
  for (const [kind, file, found] of [
    ['model', 'assets/decoders.js', /io\/decoders\.ts/],
    ['scene3d', 'assets/DRACOLoader.js', /DRACOLoader/],
    ['scene3d', 'assets/KTX2Loader.js', /KTX2Loader/],
    ['model', 'assets/meshopt_decoder.module.js', /meshopt_decoder/],
    ['model', 'assets/draco_decoder-AbCd1234.wasm', /draco_decoder/],
    ['scene3d', 'assets/draco_wasm_wrapper-AbCd1234.js', /draco_wasm_wrapper/],
    ['model', 'assets/basis_transcoder-AbCd1234.wasm', /basis_transcoder/],
    ['initial', 'assets/decoders.js', /io\/decoders\.ts/],
  ]) {
    const broken = decoders()
    if (kind === 'initial') broken.initialJavaScript.push({ file })
    else broken.firstOpen[kind].push(file)
    const where = kind === 'initial' ? 'the initial shell' : `${kind}'s first open`
    assert.match(
      decoderErrors(broken).join('\n'),
      new RegExp(`glTF decoder.* entered ${where}: .*${found.source}`),
      `${file} in ${kind}`,
    )
  }
})

test("each viewer's first open stays within its Brotli budget", () => {
  assert.equal(VIEWER_FIRST_OPEN_BROTLI.archive, 60 * 1024)
  assert.equal(VIEWER_FIRST_OPEN_BROTLI.ebook, 250 * 1024)
  assert.equal(VIEWER_FIRST_OPEN_BROTLI.model, 250 * 1024)
  assert.equal(VIEWER_FIRST_OPEN_BROTLI.audio, 150 * 1024)
  assert.equal(VIEWER_FIRST_OPEN_BROTLI.scene3d, 200 * 1024)
  assert.equal(VIEWER_FIRST_OPEN_BROTLI.paged, 60 * 1024)
  assert.equal(VIEWER_FIRST_OPEN_BROTLI.cad, 60 * 1024)
  const report = viewerReport()
  report.sizes.find((entry) => entry.file === 'assets/archive.js').brotli = 61 * 1024
  report.sizes.find((entry) => entry.file === 'assets/audio.js').brotli = 151 * 1024
  // the 3D editor counts three.js and core with its own code
  report.sizes.find((entry) => entry.file === 'assets/scene3d.js').brotli = 251 * 1024
  const { errors } = viewerChecks(report)
  assert.equal(errors.length, 3)
  assert.match(errors[0], /archive's own first-open code is 61\.0 KiB Brotli, over 60 KiB/)
  assert.match(errors[1], /audio's own first-open code is 151\.0 KiB Brotli, over 150 KiB/)
  assert.match(errors[2], /scene3d's own first-open code is 401\.0 KiB Brotli, over 200 KiB/)
  // every new kind has a request budget of at most 12
  for (const kind of [
    'ebook',
    'archive',
    'font',
    'email',
    'calendar',
    'notebook',
    'video',
    'model',
    'audio',
    'scene3d',
    'paged',
    'cad',
  ])
    assert.ok(FIRST_OPEN_REQUESTS[kind] <= 12, kind)
})

test('the hex viewer stays out of the shell and every other first open', () => {
  const report = viewerReport()
  report.modules['assets/hex.js'] = ['/r/packages/viewer-hex/src/index.ts']
  report.sizes.push({ file: 'assets/hex.js', brotli: 4 * 1024 })
  report.firstOpen.hex = ['assets/kit.js', 'assets/hex.js']
  const ok = viewerChecks(report)
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.sizes.hex, 4 * 1024)
  assert.ok(FIRST_OPEN_REQUESTS.hex <= 20)
  for (const [kind, found] of [
    ['initial', /initial shell: .*viewer-hex/],
    ['docs', /docs's first open: .*viewer-hex/],
    ['archive', /archive's first open: .*viewer-hex/],
  ]) {
    const broken = structuredClone(report)
    if (kind === 'initial') broken.initialJavaScript.push({ file: 'assets/hex.js' })
    else broken.firstOpen[kind].push('assets/hex.js')
    assert.match(viewerChecks(broken).errors.join('\n'), found, kind)
  }
  report.sizes.find((entry) => entry.file === 'assets/hex.js').brotli = 21 * 1024
  assert.match(viewerChecks(report).errors.join('\n'), /hex's own first-open code is 21\.0 KiB/)
})

test("the full picture editor's lazy parts stay out of the first open", () => {
  const parts = [
    'layers/composite.ts',
    'filters/blur.ts',
    'warp/mesh.ts',
    'tools/quick-select.ts',
    'tools/pen.ts',
    'tools/pen-path.ts',
    'adjust/registry.ts',
    'size/ImageSize.svelte',
  ]
  for (const part of parts) {
    const report = {
      modules: {
        'assets/picture.js': ['/r/packages/image-editor/src/ImageEditor.svelte'],
        'assets/part.js': [`/r/packages/image-editor/src/${part}`],
      },
      firstOpen: { image: ['assets/picture.js', 'assets/part.js'] },
    }
    assert.equal(pictureLazyErrors(report).length, 1, part)
    assert.deepEqual(
      pictureLazyErrors({ ...report, firstOpen: { image: ['assets/picture.js'] } }),
      [],
      part,
    )
  }
})

test("the picture editor's first open keeps its cap and the whole editor 260 KiB", () => {
  assert.equal(IMAGE_EDITOR_BROTLI, 260 * 1024)
  const sizes = [
    { file: 'assets/picture.js', brotli: 60 * 1024 },
    { file: 'assets/ui.js', brotli: 20 * 1024 },
    { file: 'assets/layers.js', brotli: 30 * 1024 },
  ]
  const preload = { opening: { image: ['assets/picture.js', 'assets/ui.js', 'assets/ui.js'] } }
  const report = {
    sizes,
    modules: {
      'assets/picture.js': ['/r/packages/image-editor/src/ImageEditor.svelte'],
      'assets/ui.js': ['/r/packages/ui/src/menu.ts'],
      'assets/layers.js': ['/r/packages/image-editor/src/layers/composite.ts'],
    },
  }
  const open = pictureFirstOpen(preload, report)
  assert.equal(open.bytes, 80 * 1024)
  assert.deepEqual(open.errors, [])
  const over = pictureFirstOpen(preload, report, 79 * 1024)
  assert.match(over.errors.join(), /first open is 80\.0 KiB Brotli, over its cap of 79 KiB/)
  assert.ok(PICTURE_FIRST_OPEN_BROTLI >= 90 * 1024)
  const whole = imageEditorChecks(report)
  assert.equal(whole.sizes.editor, 90 * 1024)
  assert.deepEqual(whole.errors, [])
  const big = imageEditorChecks({
    ...report,
    sizes: [...sizes.slice(0, 2), { file: 'assets/layers.js', brotli: 250 * 1024 }],
  })
  assert.match(big.errors.join(), /over its budget of 260 KiB/)
})

test("three.js and the 3D model element's lazy parts stay out of Design's and Slides' first open", () => {
  const report = {
    initialJavaScript: [{ file: 'assets/shell.js' }],
    modules: {
      'assets/shell.js': ['/r/apps/web/src/main.ts'],
      'assets/artboard.js': [
        '/r/packages/artboard/src/model3d/Model3dBody.svelte',
        '/r/packages/artboard/src/model3d/camera.ts',
        '/r/packages/artboard/src/model3d/poster.ts',
      ],
      'assets/docs.js': [
        '/r/packages/docs-core/src/editor/extensions.ts',
        '/r/packages/docs-core/src/model3d/picture.ts',
      ],
      // the stale check and core's plain-number parts load on use (docs-model3d.md)
      'assets/embed.js': [
        '/r/packages/docs-core/src/model3d/poster.ts',
        '/r/packages/scene3d-core/src/embed/camera.ts',
        '/r/packages/scene3d-core/src/embed/glb.ts',
      ],
      'assets/draw.js': [
        '/r/packages/artboard/src/model3d/draw.ts',
        '/r/node_modules/three/build/three.module.js',
        '/r/packages/scene3d-core/src/render/picture.ts',
      ],
      'assets/live.js': ['/r/packages/artboard/src/model3d/live.ts'],
    },
    firstOpen: {
      design: ['assets/artboard.js'],
      slides: ['assets/artboard.js'],
      docs: ['assets/docs.js'],
    },
  }
  assert.deepEqual(model3dLazyErrors(report), [])
  for (const kind of ['design', 'slides', 'docs']) {
    const errors = model3dLazyErrors({
      ...report,
      firstOpen: { ...report.firstOpen, [kind]: [...report.firstOpen[kind], 'assets/draw.js'] },
    })
    assert.equal(errors.length, 3)
    assert.match(errors.join(), new RegExp(`entered ${kind}: .*three\\.module\\.js`))
  }
  for (const kind of ['design', 'slides', 'docs'])
    assert.deepEqual(
      model3dLazyErrors({
        ...report,
        firstOpen: { ...report.firstOpen, [kind]: [...report.firstOpen[kind], 'assets/embed.js'] },
      }),
      [
        `A part of the 3D model element loaded on use entered ${kind}: /r/packages/scene3d-core/src/embed/camera.ts`,
        `A part of the 3D model element loaded on use entered ${kind}: /r/packages/scene3d-core/src/embed/glb.ts`,
      ],
    )
  const shell = model3dLazyErrors({
    ...report,
    initialJavaScript: [{ file: 'assets/shell.js' }, { file: 'assets/live.js' }],
  })
  assert.deepEqual(shell, [
    'A part of the 3D model element loaded on use entered the initial shell: /r/packages/artboard/src/model3d/live.ts',
  ])
})

test("three.js and the 3D clip stay out of a video's first open", () => {
  // video.md, 12: the timeline and its preview stage load the 3D clip with import()
  const report = {
    modules: {
      'assets/artboard.js': ['/r/packages/artboard/src/model3d/camera.ts'],
      'assets/timeline.js': [
        '/r/packages/artboard/src/components/video/Timeline.svelte',
        '/r/packages/artboard/src/components/video/stage-model3d.ts',
        // the at-rest test whether a model moves (docs-model3d.md, Laziness and budgets)
        '/r/packages/artboard/src/model3d/moves.ts',
      ],
      'assets/clip.js': [
        '/r/packages/scene3d-core/src/embed/clip.ts',
        '/r/node_modules/three/build/three.core.js',
      ],
      // the export's worker may load it on use
      'worker:assets/video.worker.js': [
        '/r/packages/artboard/src/components/video/stage-model3d.ts',
        '/r/node_modules/three/build/three.core.js',
      ],
    },
    firstOpen: { design: ['assets/artboard.js'] },
  }
  assert.deepEqual(model3dLazyErrors(report), [])
  const errors = model3dLazyErrors({
    ...report,
    modules: {
      ...report.modules,
      'assets/timeline.js': [
        ...report.modules['assets/timeline.js'],
        ...report.modules['assets/clip.js'],
      ],
    },
  })
  assert.equal(errors.length, 2)
  assert.match(errors.join(), /entered video: .*embed\/clip\.ts/)
  // core's plain-number parts are no exception (docs-model3d.md, Laziness and budgets)
  const embed = model3dLazyErrors({
    ...report,
    modules: {
      ...report.modules,
      'assets/timeline.js': [
        ...report.modules['assets/timeline.js'],
        '/r/packages/scene3d-core/src/embed/glb.ts',
      ],
    },
  })
  assert.deepEqual(embed, [
    'A part of the 3D model element loaded on use entered video: /r/packages/scene3d-core/src/embed/glb.ts',
  ])
})

test('the website model viewer is its own chunk within 200 KiB Brotli', () => {
  const viewer = '/r/packages/artboard/src/model3d/site/viewer.ts'
  const report = {
    modules: {
      'worker:assets/viewer-a1.js': [viewer, '/r/node_modules/three/build/three.core.js'],
      'assets/export.js': ['/r/packages/artboard/src/model3d/site/export.ts'],
    },
    sizes: [{ file: 'assets/viewer-a1.js', brotli: 130 * 1024 }],
  }
  assert.deepEqual(model3dViewerChecks(report), { errors: [], bytes: 130 * 1024 })
  const big = model3dViewerChecks({
    ...report,
    sizes: [{ file: 'assets/viewer-a1.js', brotli: 210 * 1024 }],
  })
  assert.match(big.errors.join(), /210\.0 KiB Brotli, over its budget of 200 KiB/)
  const onPage = model3dViewerChecks({
    ...report,
    modules: { ...report.modules, 'assets/artboard.js': [viewer] },
  })
  assert.match(onPage.errors.join(), /assets\/artboard\.js bundles the website 3D viewer/)
  assert.match(model3dViewerChecks({ modules: {} }).errors.join(), /No chunk/)
  // one three.js in the viewer
  const twice = model3dViewerChecks({
    ...report,
    modules: {
      ...report.modules,
      'worker:assets/viewer-a1.js': [
        viewer,
        '/r/node_modules/three/build/three.core.js',
        '/r/packages/scene3d-core/node_modules/three/build/three.core.js',
      ],
    },
  })
  assert.match(twice.errors.join(), /holds 2 copies of three\.js/)
  // the exporter and the viewer stay out of Design's first open
  const lazy = model3dLazyErrors({
    modules: { 'assets/artboard.js': ['/r/packages/artboard/src/model3d/site/export.ts'] },
    firstOpen: { design: ['assets/artboard.js'] },
  })
  assert.equal(lazy.length, 1)
  // so do the 3D editor's model library and its catalogue (From the model library)
  const library = model3dLazyErrors({
    modules: {
      'assets/artboard.js': [
        '/r/apps/scene3d/src/library/pick.ts',
        '/r/packages/model-library/catalogue.json',
      ],
    },
    firstOpen: { slides: ['assets/artboard.js'] },
  })
  assert.equal(library.length, 2)
  assert.match(library.join(), /entered slides: .*apps\/scene3d\/src\/library\/pick\.ts/)
})

test('the video modules load only for a video document', () => {
  // video.md, 2 (Budgets): the timeline, the audio lanes, the sound planner and mix,
  // HyperFrames, the AI's video ops, audio-core and anime.js are dynamic imports of a video
  // document or of their use, never in Design's, Slides' or the PDF editor's first open (its
  // entry or the preload's opening list); the document model and the keyframes effect are
  // every design's
  const report = (extra, opening = []) => [
    {
      modules: {
        'assets/artboard.js': [
          '/r/packages/artboard/src/mount.ts',
          '/r/packages/artboard/src/video/model.ts',
          '/r/packages/artboard/src/animation/effects/keyframes.ts',
          // a template's sound and captions copied by New from template: every design's
          '/r/packages/artboard/src/utils/template-sound.ts',
        ],
        'assets/timeline.js': ['/r/packages/artboard/src/components/video/Timeline.svelte'],
        'assets/pickers.js': ['/r/packages/artboard/src/components/video/audio/AddClipMenu.svelte'],
        'assets/retime.js': ['C:\\r\\packages\\artboard\\src\\video\\retime.ts'],
        'assets/mix.js': ['/r/packages/artboard/src/export/video/audio-mix.ts'],
        'assets/read.js': ['/r/packages/artboard/src/export/video/audio-read.ts'],
        'assets/plan.js': ['/r/packages/artboard/src/export/video/audio-plan.ts'],
        'assets/import.js': ['/r/packages/artboard/src/export/hyperframes/import.ts'],
        'assets/ops.js': ['/r/packages/artboard/src/agent/video-ops.ts'],
        'assets/audio-core.js': ['/r/packages/audio-core/src/peaks.ts'],
        'assets/anime.js': ['/r/node_modules/animejs/dist/modules/index.js'],
        'assets/hyperframes.js': ['/r/node_modules/@hyperframes/core/dist/index.js'],
        'assets/captions-io.js': ['/r/packages/artboard/src/components/video/captions-io.ts'],
        'assets/subtitles.js': ['/r/packages/artboard/src/video/subtitles.ts'],
        'assets/caption-frames.js': ['/r/packages/artboard/src/export/video/caption-frames.ts'],
        'assets/caption-page.js': ['/r/packages/artboard/src/export/video/captions.ts'],
        'assets/caption-ops.js': ['/r/packages/artboard/src/agent/video-captions.ts'],
        'assets/template-music.js': [
          '/r/packages/artboard/src/components/video/template-music.ts',
          '/r/packages/artboard/src/video/template-music.ts',
        ],
      },
      firstOpen: { design: ['assets/artboard.js'], slides: ['assets/artboard.js', ...extra] },
    },
    { opening: { design: ['assets/artboard.js'], pdf: opening } },
  ]
  assert.deepEqual(videoFirstOpenErrors(...report([])), [])
  for (const [file, found] of [
    ['assets/timeline.js', /components\/video\/Timeline/],
    ['assets/pickers.js', /components\/video\/audio\/AddClipMenu/],
    ['assets/retime.js', /video\/retime\.ts/],
    ['assets/mix.js', /audio-mix\.ts/],
    ['assets/read.js', /audio-read\.ts/],
    ['assets/plan.js', /audio-plan\.ts/],
    ['assets/import.js', /hyperframes\/import\.ts/],
    ['assets/ops.js', /agent\/video-ops\.ts/],
    ['assets/audio-core.js', /audio-core/],
    ['assets/anime.js', /animejs/],
    ['assets/hyperframes.js', /hyperframes/],
    // captions (video.md, 10): loaded on use, like the rest of the timeline
    ['assets/captions-io.js', /components\/video\/captions-io\.ts/],
    ['assets/subtitles.js', /video\/subtitles\.ts/],
    ['assets/caption-frames.js', /export\/video\/caption-frames\.ts/],
    ['assets/caption-page.js', /export\/video\/captions\.ts/],
    ['assets/caption-ops.js', /agent\/video-captions\.ts/],
    // a template's library music is rendered on use (video.md, 1)
    ['assets/template-music.js', /video\/template-music\.ts/],
  ])
    assert.match(
      videoFirstOpenErrors(...report([file])).join('\n'),
      new RegExp(`Video code entered slides's first open: .*${found.source}`),
      file,
    )
  // the preload's opening list counts too, and the PDF editor's
  assert.match(
    videoFirstOpenErrors(...report([], ['assets/plan.js'])).join('\n'),
    /Video code entered pdf's first open: .*audio-plan\.ts/,
  )
})

test('the svg artwork code loads only when a document needs it', () => {
  // docs/spec/svg-editor.md, Artwork in Design and Video: @gladoffice/svg/artwork is a
  // lazy chunk of its own, neither in the shell nor in an artboard editor's first open
  const report = (initial = [], firstOpen = []) => [
    {
      initialJavaScript: [{ file: 'assets/index.js' }, ...initial.map((file) => ({ file }))],
      modules: {
        'assets/index.js': ['/r/apps/web/src/main.ts'],
        'assets/artboard.js': [
          '/r/packages/artboard/src/mount.ts',
          '/r/packages/artboard/src/media/artwork.ts',
        ],
        'assets/artwork.js': [
          '/r/apps/svg/src/artwork.ts',
          'C:\\r\\apps\\svg\\src\\io\\lottie-import.ts',
        ],
        'assets/svg.js': ['/r/apps/svg/src/mount.ts'],
      },
      firstOpen: { design: ['assets/artboard.js', ...firstOpen], svg: ['assets/svg.js'] },
    },
    { opening: { slides: ['assets/artboard.js'], svg: ['assets/artwork.js'] } },
  ]
  // the SVG editor itself opens with its own code; the artboard's string tests are eager
  assert.deepEqual(svgArtworkErrors(...report()), [])
  assert.match(
    svgArtworkErrors(...report(['assets/artwork.js'])).join('\n'),
    /SVG artwork code entered the initial shell: .*apps\/svg\/src\/artwork\.ts/,
  )
  assert.match(
    svgArtworkErrors(...report([], ['assets/artwork.js'])).join('\n'),
    /SVG artwork code entered design's first open: .*lottie-import\.ts/,
  )
  const [built, preload] = report()
  preload.opening.slides.push('assets/svg.js')
  assert.match(
    svgArtworkErrors(built, preload).join('\n'),
    /SVG artwork code entered slides's first open: .*apps\/svg\/src\/mount\.ts/,
  )
  // the chunk must be built at all: the artboard loads it with import()
  delete built.modules['assets/artwork.js']
  assert.match(svgArtworkErrors(built, {}).join('\n'), /No chunk carries @gladoffice\/svg\/artwork/)
})

test('the handouts writer and the Word exporter stay out of the shell and the Slides and Design first open', () => {
  const report = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    firstOpen: { slides: ['assets/island.js'] },
    modules: {
      'assets/index.js': ['apps/web/src/main.ts'],
      'assets/island.js': ['packages/artboard/src/island.ts'],
      'assets/handouts.js': ['packages/artboard/src/export/handouts.ts'],
      'assets/docx.js': [
        'packages/artboard/src/export/docx.ts',
        'packages/pdf2docx/src/convert-pages.ts',
      ],
    },
  }
  assert.deepEqual(slidesConversionErrors(report, { opening: { design: ['assets/mount.js'] } }), [])
  assert.match(
    slidesConversionErrors(report, { opening: { design: ['assets/handouts.js'] } }).join('\n'),
    /first open: packages\/artboard\/src\/export\/handouts\.ts/,
  )
  assert.match(
    slidesConversionErrors({
      ...report,
      initialJavaScript: [{ file: 'assets/docx.js' }],
    }).join('\n'),
    /initial shell: packages\/pdf2docx\/src\/convert-pages\.ts/,
  )
})

test("Code & Text's conversions and the YAML and TOML libraries load only on a Save As", () => {
  const report = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    modules: {
      'assets/index.js': ['/r/apps/web/src/main.ts'],
      'assets/code.js': [
        '/r/apps/code/src/mount.svelte.ts',
        '/r/node_modules/@lezer/yaml/dist/index.js',
      ],
      'assets/data.js': ['/r/apps/code/src/convert/data.ts', '/r/apps/code/src/convert/xml.ts'],
      'assets/yaml.js': ['/r/node_modules/yaml/browser/dist/index.js'],
      'assets/toml.js': ['/r/node_modules/smol-toml/dist/index.js'],
    },
    firstOpen: { code: ['assets/code.js'], docs: ['assets/docs.js'] },
  }
  assert.deepEqual(codeConvertErrors(report), [])
  report.firstOpen.code.push('assets/yaml.js')
  report.firstOpen.docs.push('assets/data.js')
  report.initialJavaScript.push({ file: 'assets/toml.js' })
  const errors = codeConvertErrors(report).join('\n')
  assert.match(errors, /code first open: .*node_modules\/yaml\//)
  assert.match(errors, /docs first open: .*convert\/data\.ts/)
  assert.match(errors, /initial shell: .*smol-toml/)
})

test('the magic table, legacy text and unknown-file routing load only for a file its name does not place', () => {
  const report = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    modules: {
      'assets/index.js': ['/r/apps/web/src/main.ts', '/r/packages/platform/src/text.ts'],
      'assets/hex.js': ['/r/packages/viewer-hex/src/index.ts'],
      'assets/magic.js': ['/r/packages/platform/src/magic.ts'],
      'assets/unknown-file.js': ['/r/apps/web/src/unknown-file.ts'],
      'assets/text-legacy.js': ['/r/packages/platform/src/text-legacy.ts'],
      'assets/code.js': ['/r/apps/code/src/mount.svelte.ts'],
    },
    // the hex viewer names the type with the magic table: its own code
    firstOpen: { hex: ['assets/hex.js', 'assets/magic.js'], code: ['assets/code.js'] },
  }
  assert.deepEqual(unknownFileErrors(report), [])
  report.firstOpen.code.push('assets/text-legacy.js', 'assets/magic.js')
  report.firstOpen.docs = ['assets/unknown-file.js']
  report.initialJavaScript.push({ file: 'assets/magic.js' })
  const errors = unknownFileErrors(report).join('\n')
  assert.match(errors, /legacy text reader entered the code first open: .*text-legacy\.ts/)
  assert.match(errors, /magic-byte table entered the code first open: .*magic\.ts/)
  assert.match(errors, /magic-byte table entered the initial shell: .*magic\.ts/)
  assert.match(errors, /unknown-file routing entered the docs first open: .*unknown-file\.ts/)
  assert.doesNotMatch(errors, /hex first open/)
})

test("the picture decoder stays out of the PDF editor's first open", () => {
  const report = {
    modules: {
      // PDFium is the PDF editor's own engine, although the picture editor also loads it
      'assets/pdf.js': [
        '/repo/apps/pdf/src/web/index.ts',
        '/repo/node_modules/@embedpdf/pdfium/dist/index.browser.js',
      ],
      'assets/codec.js': ['/repo/packages/image-editor/src/codec.ts'],
      'worker:assets/formats.worker.js': [
        '/repo/packages/image-editor/src/formats/formats.worker.ts',
        '/repo/node_modules/utif2/UTIF.js',
      ],
    },
    firstOpen: { pdf: ['assets/pdf.js'], image: ['assets/codec.js'] },
  }
  assert.deepEqual(pdfPictureDecoderErrors(report), [])
  for (const file of ['assets/codec.js', 'assets/formats.worker.js']) {
    const errors = pdfPictureDecoderErrors({
      ...report,
      firstOpen: { pdf: ['assets/pdf.js', file] },
    })
    assert.ok(errors.length >= 1)
    assert.match(errors.join(), /PDF editor's first open: .*image-editor\/src\//)
  }
})

test('the picture batch dialog loads only on Batch convert', () => {
  const report = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    modules: {
      'assets/index.js': ['/r/apps/web/src/main.ts'],
      'assets/picture.js': ['/r/packages/image-editor/src/shell.svelte.ts'],
      'assets/viewers.js': ['/r/apps/web/src/components/ViewersPage.svelte'],
      'assets/batch.js': [
        '/r/packages/image-editor/src/batch/BatchDialog.svelte',
        '/r/packages/image-editor/src/batch/batch.ts',
      ],
      'assets/batch-open.js': ['/r/packages/image-editor/src/batch/open.ts'],
    },
    firstOpen: { image: ['assets/picture.js'] },
  }
  assert.deepEqual(pictureBatchErrors(report, { opening: { image: ['assets/picture.js'] } }), [])
  const inPicture = pictureBatchErrors(report, {
    opening: { image: ['assets/picture.js', 'assets/batch.js'] },
  })
  assert.match(inPicture.join('\n'), /image first open: .*src\/batch\/BatchDialog\.svelte/)
  report.firstOpen.image.push('assets/batch.js')
  report.initialJavaScript.push({ file: 'assets/batch-open.js' })
  const errors = pictureBatchErrors(report)
  assert.equal(errors.length, 2)
  assert.match(errors.join('\n'), /initial shell: .*src\/batch\/open\.ts/)
})

test('the DESIGN.md parser stays out of every first open', async () => {
  const { designMdErrors } = await import('../check-web-build.mjs')
  const report = {
    initialJavaScript: [{ file: 'assets/shell.js' }],
    modules: {
      'assets/shell.js': ['/r/apps/web/src/main.ts'],
      'assets/artboard.js': ['/r/packages/artboard/src/index.ts'],
      'assets/docs.js': ['/r/apps/docs/src/web/mount.ts'],
      'assets/designmd.js': [
        '/r/packages/stylepick/src/designmd/parse.ts',
        '/r/packages/stylepick/src/designmd/theme.ts',
      ],
    },
    firstOpen: { design: ['assets/artboard.js'], docs: ['assets/docs.js'] },
  }
  assert.deepEqual(designMdErrors(report), [])
  for (const kind of ['design', 'docs']) {
    const errors = designMdErrors({
      ...report,
      firstOpen: { ...report.firstOpen, [kind]: [...report.firstOpen[kind], 'assets/designmd.js'] },
    })
    assert.equal(errors.length, 2)
    assert.match(errors[0], new RegExp(`entered ${kind}'s first open: .*designmd/parse\\.ts`))
  }
  assert.match(
    designMdErrors({
      ...report,
      initialJavaScript: [{ file: 'assets/shell.js' }, { file: 'assets/designmd.js' }],
    }).join(),
    /entered the initial shell/,
  )
})

test('a build with 3D off holds no 3D editor or model library module; a build with 3D on may', () => {
  const modules = {
    'assets/a.js': ['/repo/apps/scene3d/src/index.ts'],
    'assets/b.js': [
      '/repo/packages/model-library/src/catalog.ts',
      '/repo/packages/viewer-model/src/index.ts',
    ],
  }
  assert.equal(feature3dOffErrors({ feature3d: false, modules }).length, 2)
  assert.deepEqual(feature3dOffErrors({ feature3d: true, modules }), [])
  assert.deepEqual(
    feature3dOffErrors({
      feature3d: false,
      modules: { 'assets/c.js': ['/repo/packages/viewer-model/src/index.ts'] },
    }),
    [],
  )
})

test('a build with SVG off holds no SVG editor module but may hold its shared artwork reader', () => {
  const modules = {
    'assets/a.js': ['/repo/apps/svg/src/index.ts', '/repo/apps/svg/src/components/Canvas.svelte'],
    'assets/b.js': ['/repo/apps/web/src/svg-assets.ts', '/repo/apps/svg/src/artwork.ts'],
  }
  assert.equal(featureSvgOffErrors({ featureSvg: false, modules }).length, 3)
  assert.deepEqual(featureSvgOffErrors({ featureSvg: true, modules }), [])
  assert.deepEqual(
    featureSvgOffErrors({
      featureSvg: false,
      // the SVG assets source stays (svg-editor.md, SVG assets)
      modules: {
        'assets/c.js': [
          '/repo/apps/svg/src/artwork.ts',
          '/repo/apps/svg/src/samples.ts',
          '/repo/apps/svg/src/assets/AssetPicker.svelte',
        ],
      },
    }),
    [],
  )
})
