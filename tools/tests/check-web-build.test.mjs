// SPDX-License-Identifier: Apache-2.0
// The module graph rules, budgets and site limits tools/check-web-build.mjs applies to every
// web build; the lazy-loading rules are in check-web-build-lazy.test.mjs.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import {
  checkModuleGraph,
  chunkCycleErrors,
  converterErrors,
  DOCS_FIRST_OPEN_BROTLI,
  fontStylesheetErrors,
  fontsInSiteErrors,
  trueTypeFaceErrors,
  cliDownloadErrors,
  rasterFormatErrors,
  headerFileErrors,
  hostLimitErrors,
  nearLimitWarnings,
  WORKER_FILES,
  workerSiteErrors,
  picturesInSiteErrors,
  pickerErrors,
  pictureIndexErrors,
  pictureLibraryErrors,
  PICTURE_INDEX_GZIP,
  pickerDataErrors,
  PICKER_GZIP,
  PICKER_NAMES_GZIP,
  PROMPT_GZIP,
  engineChecks,
  engineWorkerLoadErrors,
  ENGINE_GZIP,
  FIRST_OPEN_MS,
  middleClickOpeningErrors,
  packageFolderOpeningErrors,
  platformEntryErrors,
  audioEffectOpeningErrors,
  audioOfflineErrors,
  onUseOpeningErrors,
  PICKER_BROWSE_GZIP,
  PICKER_SEARCH_GZIP,
  openingListErrors,
  preloadErrors,
  SHEETS_FIRST_OPEN_BROTLI,
  shellInEditorErrors,
  SLIDES_FIRST_OPEN_CSS_BROTLI,
  slidesCssErrors,
  siteLimitErrors,
  templatePictureErrors,
  styleSiteOwnFolders,
  templateDataErrors,
  templateDataSizes,
  templateShardErrors,
  musicLibraryErrors,
} from '../check-web-build.mjs'
import { LIBRARY_BUDGETS, libraryCatalogs } from '../../packages/music-library/scripts/budgets.mjs'
import { CATALOGUE_BUDGETS } from '../../packages/templates/scripts/catalog-files.mjs'
import { TEMPLATE_SHARDS, templateShardFile } from '../../packages/templates/scripts/shards.mjs'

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

test('shell dialogs and document tab controls stay out of the initial shell', () => {
  for (const id of [
    'apps/web/src/components/Dialogs.svelte',
    'apps/web/src/components/TabMenu.svelte',
    'apps/web/src/components/TabPlayback.svelte',
    'apps/web/src/components/EditorChoiceStrip.svelte',
    'apps/web/src/i18n/en-late.ts',
    'apps/web/src/package-formats.ts',
    'apps/web/src/lib/open-link.ts',
    'packages/platform/src/desktop-network.ts',
    'packages/ui/src/svelte/MenuSelect.svelte',
    'packages/ui/src/svelte/menu.ts',
  ])
    assert.match(checkModuleGraph(report([id])).join(), /entered the initial shell/, id)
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

// the RC of 2026-12-17: the code field's chunk and code-diff imported each other
const codeDiffCycle = {
  'apps/code/src/CodeField.svelte': {
    file: 'assets/index-kBRvGKTb.js',
    imports: ['diff', 'svelte'],
    css: ['assets/index-kBRvGKTb.css'],
  },
  diff: { file: 'assets/code-diff-DvhAA0qg.js', imports: ['apps/code/src/CodeField.svelte'] },
  svelte: { file: 'assets/svelte-C116zUjz.js' },
  home: { file: 'assets/home-DD1T32K9.js', imports: ['svelte'], dynamicImports: ['diff'] },
}

test('a static import cycle between chunks fails the build', () => {
  assert.deepEqual(chunkCycleErrors(codeDiffCycle), [
    'These chunks import each other statically, so one runs before another is initialised: assets/code-diff-DvhAA0qg.js, assets/index-kBRvGKTb.js (architecture.md, Chunk grouping rules 9)',
  ])
  const longer = structuredClone(codeDiffCycle)
  longer.diff.imports = ['home']
  longer.home.imports.push('apps/code/src/CodeField.svelte')
  assert.match(
    chunkCycleErrors(longer).join('|'),
    /: assets\/code-diff-\w+\.js, assets\/home-\w+\.js, assets\/index-\w+\.js \(/,
  )
  // an import() is not a cycle: it runs after the importer is initialised
  const lazy = structuredClone(codeDiffCycle)
  lazy.diff.imports = []
  lazy.diff.dynamicImports = ['apps/code/src/CodeField.svelte']
  assert.deepEqual(chunkCycleErrors(lazy), [])
})

test("no chunk an editor can reach loads the shell's start", () => {
  // Rollup put the gallery's card, which Docs reaches, with the shell's shelf (2026-12-24)
  const manifest = {
    'index.html': { file: 'assets/home-1.js', isEntry: true, imports: ['basics'] },
    'editor.html': { file: 'assets/editor-1.js', isEntry: true, dynamicImports: ['docs'] },
    docs: { file: 'assets/docs-1.js', imports: ['basics'], dynamicImports: ['picture'] },
    picture: { file: 'assets/picture-1.js', imports: ['shelf'] },
    shelf: { file: 'assets/shelf-1.js', imports: ['index.html'] },
    basics: { file: 'assets/basics-1.js' },
  }
  assert.deepEqual(shellInEditorErrors(manifest), [
    "editor.html can load the shell's own start, apps/web/src/main.ts, inside an editor: assets/editor-1.js → import() assets/docs-1.js → import() assets/picture-1.js → assets/shelf-1.js → assets/home-1.js (architecture.md, Chunk grouping rules 10)",
  ])
  // what the shell and an editor share sits in a chunk of its own
  manifest.shelf.imports = ['basics']
  assert.deepEqual(shellInEditorErrors(manifest), [])
})

test('the SVG editor stays out of the initial shell', () => {
  for (const id of ['/repo/apps/svg/src/index.ts', 'C:\\repo\\apps\\svg\\src\\engine\\sample.ts'])
    assert.match(checkModuleGraph(report([id])).join(), /entered the initial shell/, id)
  // a first open within its modelled time (svg-editor.md, Shell; quality.md, First-open time)
  assert.equal(FIRST_OPEN_MS.svg, 1270)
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

test('Sheets first open excludes the function catalogue, the AI surface and opentype.js', () => {
  for (const module of [
    'node_modules/opentype.js/dist/opentype.mjs',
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
    'apps/sheets/src/renderer/print-scale.ts',
    'apps/sheets/src/renderer/print-settings.ts',
    'apps/sheets/src/renderer/page-break-preview.tsx',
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

test('Sheets first open excludes Find and Replace', () => {
  for (const module of [
    'node_modules/@univerjs/find-replace/lib/es/index.js',
    'node_modules/@univerjs/sheets-find-replace/lib/es/index.js',
    'apps/sheets/src/renderer/find-feature.ts',
    'apps/sheets/src/renderer/lazy-find.ts',
    'apps/sheets/src/renderer/sparse-find.ts',
    'apps/sheets/src/renderer/replace-autosearch.ts',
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

test('Sheets first open excludes the reader of a paste and Text to Columns', () => {
  for (const module of ['region-paste', 'text-to-columns', 'validation-limits', 'panel-numbers']) {
    const build = {
      ...report([]),
      firstOpen: { sheets: ['assets/sheets.js'] },
      sizes: [{ file: 'assets/sheets.js', brotli: 1024 }],
      modules: { 'assets/sheets.js': [`apps/sheets/src/renderer/${module}.ts`] },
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

test('Sheets first open excludes the shape gallery, the draw mode and touch scrolling', () => {
  for (const module of [
    'apps/sheets/src/renderer/shape-draw.ts',
    'apps/sheets/src/renderer/touch-scroll.ts',
    'packages/ui/src/shape-library.ts',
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

test('the package-folder code is in no first open', () => {
  const report = (module) => ({ modules: { 'assets/index-ab12.js': [module] } })
  const preload = { opening: { email: ['assets/index-ab12.js'] } }
  assert.deepEqual(
    packageFolderOpeningErrors(preload, report('packages/platform/src/platform.ts')),
    [],
  )
  for (const module of [
    'packages/platform/src/package-folder.ts',
    'packages/platform/src/desktop-folder.ts',
  ])
    assert.match(
      packageFolderOpeningErrors(preload, report(module)).join(),
      /email first open holds the package-folder code/,
    )
})

test("the platform's entry chunk holds no agent RPC", () => {
  const entry = ['packages/platform/src/index.ts', 'packages/platform/src/platform.ts']
  assert.deepEqual(platformEntryErrors({ modules: { 'assets/index-ab12.js': entry } }), [])
  assert.deepEqual(
    platformEntryErrors({
      modules: { 'assets/error-report-ab12.js': ['packages/platform/src/agent-rpc.ts'] },
    }),
    [],
  )
  assert.match(
    platformEntryErrors({
      modules: { 'assets/index-ab12.js': [...entry, 'packages/platform/src/agent-rpc.ts'] },
    }).join(),
    /holds the agent RPC/,
  )
})

test("Audio's first open holds no effect Worker", () => {
  assert.deepEqual(audioEffectOpeningErrors({ opening: { audio: ['assets/index-ab12.js'] } }), [])
  assert.match(
    audioEffectOpeningErrors({
      opening: { audio: ['assets/index-ab12.js', 'assets/effect.worker-Cv1d_g5G.js'] },
    }).join(),
    /effect Worker/,
  )
  // the effect runner's chunk, with the effect dialog (config/shared-helpers.ts, audioEffectParts)
  assert.match(
    audioEffectOpeningErrors({
      opening: { audio: ['assets/index-ab12.js', 'assets/effect-run-Djm8EE2V.js'] },
    }).join(),
    /effect runner and dialog/,
  )
  // what only the effect dialog, a track that ducks, a save or a Select needs
  for (const chunk of ['unit-field', 'sound-tags', 'menu-select'])
    assert.match(
      audioEffectOpeningErrors({
        opening: { audio: ['assets/index-ab12.js', `assets/${chunk}-Djm8EE2V.js`] },
      }).join(),
      new RegExp(`first open holds ${chunk}-`),
    )
})

test("Audio's offline copy holds no 3D, artboard export or canvas, or image editor code", () => {
  const preload = { editors: { audio: ['assets/index-ab12.js', 'assets/mp3-Cd34.js'] } }
  const report = (module) => ({
    modules: {
      'assets/index-ab12.js': ['apps/audio/src/index.ts'],
      'assets/mp3-Cd34.js': ['packages/audio-core/src/encoders/mp3.ts', module],
    },
  })
  assert.deepEqual(audioOfflineErrors(preload, report('packages/audio-core/src/flac.ts')), [])
  // the artboard's module in the chunk of the sounds' names
  assert.deepEqual(
    audioOfflineErrors(preload, report('packages/artboard/src/i18n/strings-in.ts')),
    [],
  )
  for (const module of [
    'node_modules/three/build/three.module.js',
    'packages/artboard/src/export/video/encoder.ts',
    'packages/image-editor/src/codec.ts',
  ])
    assert.match(audioOfflineErrors(preload, report(module)).join(), /assets\/mp3-Cd34\.js/)
})

test('SVG first open holds no font embedding list', () => {
  const preload = { opening: { svg: ['assets/index-ab12.js'] } }
  const report = (module) => ({ modules: { 'assets/index-ab12.js': [module] } })
  assert.deepEqual(onUseOpeningErrors(preload, report('apps/svg/src/utils/text-fonts.ts')), [])
  assert.match(
    onUseOpeningErrors(preload, report('apps/svg/src/utils/font-embed-keys.ts')).join(),
    /font embedding list/,
  )
})

test('SVG first open holds no motion library', () => {
  const preload = { opening: { svg: ['assets/index-ab12.js'] } }
  const report = (module) => ({ modules: { 'assets/index-ab12.js': [module] } })
  assert.deepEqual(onUseOpeningErrors(preload, report('apps/svg/src/library/index.ts')), [])
  for (const module of ['apps/svg/src/library/motion.ts', 'apps/svg/src/library/clips.ts'])
    assert.match(onUseOpeningErrors(preload, report(module)).join(), /the motion library/)
})

test('SVG first open holds no inspector tab but Properties', () => {
  const preload = { opening: { svg: ['assets/index-ab12.js'] } }
  const report = (module) => ({ modules: { 'assets/index-ab12.js': [module] } })
  assert.deepEqual(
    onUseOpeningErrors(
      preload,
      report('apps/svg/src/components/PropertiesPanel/PropertiesPanel.svelte'),
    ),
    [],
  )
  for (const panel of [
    'LayersPanel/LayersPanel',
    'BonesPanel/BonesPanel',
    'SwatchesPanel/SwatchesPanel',
  ])
    assert.match(
      onUseOpeningErrors(preload, report(`apps/svg/src/components/${panel}.svelte`)).join(),
      /inspector tab/,
    )
})

test('SVG first open holds no timeline', () => {
  const preload = { opening: { svg: ['assets/index-ab12.js'] } }
  const report = (module) => ({ modules: { 'assets/index-ab12.js': [module] } })
  for (const part of ['Timeline.svelte', 'TransportBar.svelte', 'helpers.ts'])
    assert.match(
      onUseOpeningErrors(preload, report(`apps/svg/src/components/Timeline/${part}`)).join(),
      /the timeline/,
    )
})

test('Music first open holds no MusicXML reader and no ZIP code', () => {
  const preload = { opening: { music: ['assets/index-ab12.js'] } }
  const report = (module) => ({ modules: { 'assets/index-ab12.js': [module] } })
  // a copy writes MusicXML at once
  assert.deepEqual(
    onUseOpeningErrors(preload, report('packages/music-core/src/interchange/musicxml-export.ts')),
    [],
  )
  for (const [module, what] of [
    ['packages/music-core/src/interchange/musicxml.ts', /the MusicXML reader/],
    ['packages/music-core/src/interchange/musicxml-import.ts', /the MusicXML reader/],
    ['packages/music-core/src/interchange/musicxml-notes.ts', /the MusicXML reader/],
    ['node_modules/fflate/esm/browser.js', /the ZIP code/],
  ])
    assert.match(onUseOpeningErrors(preload, report(module)).join(), what)
})

test('the middle-click chunk is in no first open', () => {
  assert.deepEqual(
    middleClickOpeningErrors({ opening: { image: ['assets/FileMenu-ab12CD34.js'] } }),
    [],
  )
  assert.match(
    middleClickOpeningErrors({
      opening: { audio: ['assets/FileMenu-ab12CD34.js', 'assets/middle-click-Xy9_Ab12.js'] },
    }).join(),
    /audio first open loads assets\/middle-click-Xy9_Ab12\.js/,
  )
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
  assert.match(
    check(SLIDES_FIRST_OPEN_CSS_BROTLI - 1023).join(),
    /Slides first-open CSS is \d+ bytes/,
  )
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
    'packages/docs-core/src/i18n/editor/fr.ts',
    'packages/docs-core/src/i18n/table/zh.ts',
  ])
    assert.match(checkModuleGraph(build(module)).join(), /Another language's dictionary/)
  for (const module of [
    'packages/docs-core/src/i18n/app/en.ts',
    'packages/docs-core/src/i18n/ribbon/en.ts',
    'packages/docs-core/src/i18n/editor/en.ts',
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
    'packages/docx-engine/src/mtef.ts',
    'packages/docx-engine/src/glad/diagram-parts.ts',
    'packages/docx-engine/src/patch.ts',
    'packages/docx-engine/src/parse.ts',
    'node_modules/jszip/dist/jszip.min.js',
    'apps/docs/src/web-svelte/Insert.svelte',
    'apps/docs/src/web-svelte/FontDialog.svelte',
    'apps/docs/src/web-svelte/Ruler.svelte',
    'apps/docs/src/web-svelte/NavigationPane.svelte',
    'node_modules/react/index.js',
    'node_modules/marked/lib/marked.esm.js',
    'packages/pptx-engine/src/generate.ts',
    'packages/templates/scripts/detect-lang.mjs',
  ])
    assert.match(
      checkModuleGraph(build(module)).join(),
      /Docs loads on use entered Docs first open/,
    )
  for (const module of [
    'packages/docx-engine/src/glad/image-decoders.ts',
    'packages/docx-engine/src/parse.ts?slice',
    'apps/docs/src/web-svelte/Find.svelte',
    'apps/docs/src/web-svelte/Ribbon.svelte',
  ])
    assert.deepEqual(checkModuleGraph(build(module)), [])
  const worker = (module) => ({
    ...report([]),
    firstOpen: { docs: ['assets/parse-worker.js'] },
    modules: { 'worker:assets/parse-worker.js': ['packages/docx-engine/src/parse.ts', module] },
  })
  for (const reader of ['mtef', 'glad/diagram-parts', 'metafile', 'tiff'])
    assert.match(
      checkModuleGraph(worker(`packages/docx-engine/src/${reader}.ts`)).join(),
      /entered its parse worker/,
    )
  assert.deepEqual(checkModuleGraph(worker('node_modules/jszip/dist/jszip.min.js')), [])
})

test('the .gladdoc codec is not in any first-open chunk', () => {
  const build = (kind, module) => ({
    ...report([]),
    firstOpen: { [kind]: [`assets/${kind}.js`] },
    modules: { [`assets/${kind}.js`]: ['apps/docs/src/web/mount.ts', module] },
  })
  for (const kind of ['docs', 'design', 'pdf'])
    for (const module of ['packages/gladdoc/src/encode.ts', 'apps/docs/src/web/gladdoc-format.ts'])
      assert.match(
        checkModuleGraph(build(kind, module)).join(),
        new RegExp(`The .gladdoc codec entered ${kind} first open`),
      )
  assert.deepEqual(checkModuleGraph(build('docs', 'apps/docs/src/web/save-as.ts')), [])
})

test('the .gladsheet codec is not in any first-open chunk', () => {
  const build = (kind, module) => ({
    ...report([]),
    firstOpen: { [kind]: [`assets/${kind}.js`] },
    modules: { [`assets/${kind}.js`]: ['apps/sheets/src/web/index.ts', module] },
    sizes: [],
  })
  for (const kind of ['sheets', 'docs', 'design'])
    for (const module of [
      'packages/gladsheet/src/encode.ts',
      'packages/gladsheet/src/check.ts',
      'apps/sheets/src/web/gladsheet-format.ts',
    ])
      assert.match(
        checkModuleGraph(build(kind, module)).join(),
        new RegExp(`The .gladsheet codec entered ${kind} first open`),
      )
  // the bridge, the Save as type list and the light sniff may be in Sheets' first open
  for (const module of [
    'apps/sheets/src/web/bridge.ts',
    'apps/sheets/src/web/sheets-converter.ts',
    'packages/gladsheet/src/sniff.ts',
  ])
    assert.deepEqual(checkModuleGraph(build('sheets', module)), [])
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

test('Docs first open excludes the SHA-256 code of a save', () => {
  const build = {
    ...report([]),
    firstOpen: { docs: ['assets/docs.js', 'assets/sha2.js'] },
    modules: {
      'assets/docs.js': ['apps/docs/src/web/mount.ts'],
      'assets/sha2.js': [
        'node_modules/@noble/hashes/utils.js',
        'node_modules/@noble/hashes/sha2.js',
      ],
    },
  }
  assert.match(checkModuleGraph(build).join(), /SHA-256 code of a save entered Docs first open/)
  build.firstOpen.docs = ['assets/docs.js']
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

test('a site at 90 % of its file limit warns to open the next site', () => {
  // docs/spec/architecture.md, Build and hosting: an asset site (20,000) or a Worker (99,000)
  assert.deepEqual(nearLimitWarnings({ 'dist-img2': 17_999, dist: 89_099 }, ['dist']), [])
  const warnings = nearLimitWarnings(
    { 'dist-img': 19_608, 'dist-img2': 1, 'dist-font': 18_000, dist: 89_100 },
    ['dist'],
  )
  assert.equal(warnings.length, 3)
  assert.match(warnings[0], /dist-img has 19,608 files, 98 % of 20,000: open the next site/)
  assert.match(warnings[1], /dist-font has 18,000 files, 90 % of 20,000/)
  assert.match(warnings[2], /dist has 89,100 files, 90 % of 99,000/)
  // over the limit is an error, not a warning
  assert.deepEqual(nearLimitWarnings({ 'dist-img2': 20_001 }), [])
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
  // a build may leave the converter out, a deploy may not
  assert.deepEqual(converterErrors([], {}), [])
  assert.match(converterErrors([], {}, true).join(), /no office converter/)
  assert.deepEqual(converterErrors(files(10), parts, true), [])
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
  // the Video scores shard: its pieces, its files and the same ceilings
  const disk = {
    'catalog.json': { pieces: [{ id: 'a' }, { id: 'b' }], shards: [{ path: 'video/' }] },
    'video/catalog.json': { pieces: [{ id: 'video-score-001' }] },
  }
  const music = libraryCatalogs((path) => disk[path])
  assert.deepEqual(music, { pieces: ['a', 'b', 'video-score-001'], shards: ['video/'] })
  assert.equal(
    libraryCatalogs(() => undefined),
    null,
  )
  assert.match(
    musicLibraryErrors(files, music.pieces, music.shards).join(),
    /misses its shard video\/catalog\.json.*misses 1 piece files, such as video-score-001/,
  )
  const shard = [
    ...files,
    { path: 'video/catalog.json', size: 9, brotli: LIBRARY_BUDGETS.catalog + 1 },
    { path: 'pieces/video-score-001.gladmusic', size: 9 },
  ]
  assert.match(
    musicLibraryErrors(shard, music.pieces, music.shards).join(),
    /^music\/video\/catalog\.json is .* over its budget/,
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

test('a build without the font the command line downloads fails the build check', () => {
  // docs/spec/fonts.md, PDF editor
  assert.deepEqual(cliDownloadErrors(import.meta.dirname, 'check-web-build.test.mjs'), [])
  const [error] = cliDownloadErrors(import.meta.dirname, 'assets/Other-abc.gz')
  assert.match(error, /rare-han-pin\.ts/)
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

test('a raster picture that is not WebP fails the build check, except app icons, share pictures and pixel pictures', () => {
  // docs/spec/architecture.md, Pictures are WebP (owner decision, 2026-11-10); the pixel
  // pictures stay PNG (packages/templates/IMAGES.md, 11c; owner decision, 2026-12-04)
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
    'templates/img/img2-pixel-animals-pf-small-fox-pixel.png',
    'img2-pixel-animals-pf-crow-pixel.png',
    'styles/thumb/risograph.webp',
    'favicon.svg',
    'assets/icon-editor-Dcjl8pYL.png',
    'templates/img/photo.jpg',
    'styles/preview/en/hero.jpeg',
    'img/a.avif',
    'assets/spinner.gif',
    // not a pixel picture: a JPEG, outside the pictures, not the pixel family
    'templates/img/img2-pixel-crow.jpg',
    'assets/img2-pixel-crow.png',
    'templates/img/img2-typical-crow.png',
  ].map((path) => ({ path, size: 1 }))
  assert.deepEqual(rasterFormatErrors('dist', files), [
    'dist/assets/icon-editor-Dcjl8pYL.png is a raster picture that is not WebP',
    'dist/templates/img/photo.jpg is a raster picture that is not WebP',
    'dist/styles/preview/en/hero.jpeg is a raster picture that is not WebP',
    'dist/img/a.avif is a raster picture that is not WebP',
    'dist/assets/spinner.gif is a raster picture that is not WebP',
    'dist/templates/img/img2-pixel-crow.jpg is a raster picture that is not WebP',
    'dist/assets/img2-pixel-crow.png is a raster picture that is not WebP',
    'dist/templates/img/img2-typical-crow.png is a raster picture that is not WebP',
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

test("the preload list records the opening files' sizes in KiB", () => {
  const disk = { 'assets/a.js': 2049, 'assets/b.wasm': 20 }
  const sizeOf = (file) => disk[file]
  const preload = (sizes, opening = { sheets: ['assets/a.js'] }) => ({
    editors: { sheets: ['assets/a.js', 'assets/b.wasm'] },
    opening,
    sizes,
  })
  // rounded up
  assert.deepEqual(preloadErrors(preload({ 'assets/a.js': 3 }), sizeOf), [])
  assert.match(
    preloadErrors(preload({ 'assets/a.js': 2 }), sizeOf).join(),
    /assets\/a\.js is 2049 bytes, recorded as 2 KiB/,
  )
  assert.match(
    preloadErrors(preload({}), sizeOf).join(),
    /assets\/a\.js is 2049 bytes, recorded as undefined/,
  )
  assert.match(
    preloadErrors(preload({ 'assets/a.js': 3, 'assets/b.wasm': 1 }), sizeOf).join(),
    /Size recorded for assets\/b\.wasm, which no opening downloads/,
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

test("each kind's opening list holds its opening files and their sizes from the preload list", () => {
  const preload = {
    editors: { code: ['assets/a.js', 'assets/b.js'], image: ['assets/c.js'] },
    opening: { code: ['assets/a.js'], image: ['assets/c.js'] },
    sizes: { 'assets/a.js': 3, 'assets/c.js': 1 },
  }
  const lists = {
    code: { files: ['assets/a.js'], sizes: { 'assets/a.js': 3 } },
    image: { files: ['assets/c.js'], sizes: { 'assets/c.js': 1 } },
  }
  assert.deepEqual(
    openingListErrors(preload, (kind) => lists[kind]),
    [],
  )
  assert.match(
    openingListErrors(preload, (kind) => (kind === 'image' ? undefined : lists[kind])).join(),
    /No opening list written for image/,
  )
  lists.code.sizes['assets/a.js'] = 2
  assert.match(
    openingListErrors(preload, (kind) => lists[kind]).join(),
    /The opening list of code differs from editor-preload\.json/,
  )
})

test("an editor's likely files are prefetched for offline use and not part of its opening", () => {
  const sizeOf = () => 1
  const preload = (likely) => ({
    editors: { docs: ['assets/a.js', 'assets/b.js'] },
    opening: { docs: ['assets/a.js'] },
    likely: { docs: likely },
    sizes: { 'assets/a.js': 1 },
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
    sizes: { 'assets/a.js': 1 },
  })
  assert.deepEqual(preloadErrors(preload(['assets/b.js']), sizeOf), [])
  assert.match(
    preloadErrors(preload(['assets/a.js', 'assets/c.js']), sizeOf).join(),
    /on-use list of docs names assets\/a\.js, which its opening downloads.*on-use list of docs names assets\/c\.js, which its prefetch does not list/,
  )
})

test('a worker an editor starts on use is not part of its opening', () => {
  const sizeOf = () => 1
  const worker = 'assets/pptxSave.worker-x1.js'
  const preload = (opening, onUse) => ({
    editors: { slides: ['assets/a.js', worker] },
    opening: { slides: opening },
    onUse: { slides: onUse },
    sizes: Object.fromEntries(opening.map((file) => [file, 1])),
  })
  const rules = { slides: [{ worker: /\/pptxSave\.worker-[^/]+\.js$/, why: 'saves' }] }
  assert.deepEqual(preloadErrors(preload(['assets/a.js'], [worker]), sizeOf, rules), [])
  assert.match(
    preloadErrors(preload(['assets/a.js', worker], []), sizeOf, rules).join(),
    /The opening of slides downloads assets\/pptxSave\.worker-x1\.js, a worker it starts only on use/,
  )
  // Slides and Design start the PowerPoint workers on use (apps/web/src/shell-registry.ts)
  assert.match(
    preloadErrors(preload(['assets/a.js', worker], []), sizeOf).join(),
    /a worker it starts only on use/,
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
  // a keyword shard has a budget of its own: 24 KB
  assert.deepEqual(
    pictureIndexErrors([...files(1000), { path: 'keywords-0.json', gzip: 24 * 1024 }]),
    [],
  )
  assert.match(
    pictureIndexErrors([...files(1000), { path: 'keywords-1.json', gzip: 24 * 1024 + 1 }]).join(),
    /library\/keywords-1\.json .*keyword shard budget of 24 KB/,
  )
})

test('the picture index lists its parts, extra shards and sentence files, each within the budget', () => {
  const head = { parts: [['photo', 'photo-2'], ['other']], extra: ['extra-1'], keywordShards: 2 }
  const files = [
    'index.json',
    'keywords-0.json',
    'keywords-1.json',
    'names.en.json',
    ...['photo', 'photo-2', 'other', 'extra-1'].flatMap((s) => [`${s}.json`, `${s}.text.json`]),
  ]
  const all = files.map((path) => ({ path, gzip: 1000 }))
  assert.deepEqual(pictureIndexErrors(all, head), [])
  const errors = pictureIndexErrors(
    all.filter(
      ({ path }) =>
        path !== 'extra-1.text.json' && path !== 'photo-2.json' && path !== 'keywords-1.json',
    ),
    head,
  )
  assert.deepEqual(errors, [
    'Missing library/photo-2.json, which library/index.json lists',
    'Missing library/extra-1.text.json, which library/index.json lists',
    'Missing library/keywords-1.json, which library/index.json lists',
  ])
  const over = all.map((f) =>
    f.path === 'extra-1.text.json' ? { ...f, gzip: PICTURE_INDEX_GZIP + 1 } : f,
  )
  assert.match(
    pictureIndexErrors(over, head).join(),
    /library\/extra-1\.text\.json .*budget of 48 KB/,
  )
})

test('the image library stays out of the shell and the catalogue index', () => {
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

test("the engine chunk the preview worker loads reaches no chunk that touches the page's document", async () => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dist = mkdtempSync(join(tmpdir(), 'gladoffice-engine-worker-'))
  try {
    mkdirSync(join(dist, 'assets'))
    const write = (file, text) => writeFileSync(join(dist, file), text)
    write('assets/engine.js', 'import{a}from"./data.js";import"./links.js";export const e=a')
    write('assets/data.js', 'export const a=1')
    write('assets/links.js', 'export const link=()=>document.createElement("link")')
    const report = { modules: { 'assets/engine.js': ['packages/stylepick/src/engine/apply.ts'] } }
    assert.deepEqual(engineWorkerLoadErrors(report, dist), [])
    write('assets/links.js', 'document.createElement("link")')
    assert.match(
      engineWorkerLoadErrors(report, dist).join(),
      /assets\/engine\.js .*document is not defined[^]*links\.js/,
    )
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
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

test('each category needs both prebuilt files within the served size ceiling', () => {
  const limit = 1024 * 1024
  const files = [
    { path: 'catalog/poster.json', brotli: 10 },
    { path: 'search/poster.json', brotli: 20 },
    { path: 'search/poster.idx', gzip: limit },
    { path: 'search/poster.cjk', gzip: limit },
  ]
  assert.deepEqual(templateDataErrors(files, ['poster']), [])
  for (const ext of ['idx', 'cjk']) {
    const path = `search/poster.${ext}`
    assert.ok(
      templateDataErrors(
        files.filter((f) => f.path !== path),
        ['poster'],
      ).includes(`Missing template ${path}`),
    )
    assert.ok(
      templateDataErrors(
        files.map((f) => (f.path === path ? { path, gzip: limit + 1 } : f)),
        ['poster'],
      ).some((e) => e.includes(path) && e.includes('1024 KiB')),
    )
  }
})

test('template files outside the fixed shards fail the build check', () => {
  // docs/spec/architecture.md, Templates, Template shards: a fixed set, whatever the count
  const shards = Array.from(
    { length: TEMPLATE_SHARDS },
    (_, n) => `template/${n.toString(16).padStart(3, '0')}.json`,
  )
  const rest = ['catalog/poster.json', 'translations/fr/a3.json', 'stylepick/files.txt']
  assert.equal(templateShardFile('poster-x'), 'template/741.json')
  assert.deepEqual(templateShardErrors([...shards, ...rest]), [])
  // a template file of its own at the root, as before the shards
  assert.match(
    templateShardErrors([...shards, ...rest, 'poster-x.json']).join(),
    /poster-x\.json: templates belong in their shards/,
  )
  // a missing shard, and a shard outside the set
  assert.match(
    templateShardErrors([...shards.slice(1), ...rest]).join(),
    /4,095 template shards, not 4,096/,
  )
  assert.match(
    templateShardErrors([...shards, 'template/1000.json']).join(),
    /template\/1000\.json: not one of the template shards/,
  )
})

test('the sizes of All are the sums of its categories', () => {
  const sizes = templateDataSizes([
    { path: 'catalog/poster.json', brotli: 10, gzip: 20 },
    { path: 'catalog/poster.ja.json', brotli: 1, gzip: 2 },
    { path: 'catalog/menu.json', brotli: 30, gzip: 40 },
    { path: 'search/poster.json', brotli: 100, gzip: 200 },
    { path: 'search/menu.json', brotli: 300, gzip: 400 },
    { path: 'search/menu.idx', gzip: 70 },
    { path: 'search/menu.cjk', gzip: 90 },
    { path: 'search/lexicon.zh.0.json', brotli: 50, gzip: 60 },
  ])
  assert.deepEqual(sizes.categories, [
    {
      category: 'menu',
      catalogue: { brotli: 30, gzip: 40 },
      search: { brotli: 300, gzip: 400 },
      idx: 70,
      cjk: 90,
    },
    {
      category: 'poster',
      catalogue: { brotli: 10, gzip: 20 },
      search: { brotli: 100, gzip: 200 },
      idx: 0,
      cjk: 0,
    },
  ])
  assert.deepEqual(sizes.all, {
    catalogue: { brotli: 40, gzip: 60 },
    search: { brotli: 400, gzip: 600 },
    idx: 70,
    cjk: 90,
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
  // the Help site and the docs (2026-12-01)
  const help = files('help/', 6_498)
  const docs = files('docs/', 38)
  assert.deepEqual(workerSiteErrors('dist', app, headers), [])
  assert.deepEqual(workerSiteErrors('dist-styles', styles, headers), [])
  assert.deepEqual(workerSiteErrors('dist-help', help, headers), [])
  assert.deepEqual(workerSiteErrors('dist-docs', docs, headers), [])
  assert.match(
    workerSiteErrors('dist-styles', [...styles, ...files('styles/x', 50_235)], headers).join(),
    /^dist-styles has 99,001 files, over 99,000/,
  )
  assert.match(
    workerSiteErrors('dist-help', files('help/', 99_001), headers).join(),
    /^dist-help has 99,001 files/,
  )
  // each folder's own header file within the host's limits
  const many = Array.from({ length: 101 }, (_, n) => `/r${n}\n  X-A: b\n`).join('')
  assert.match(
    workerSiteErrors('dist-help', help, many).join(),
    /dist-help\/_headers has 101 rules, over 100/,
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

test("every family's font.css and face zips are on the font site, with URLs under it", async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-font-css-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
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
  // font sites: font1 holds the font1- families, checked against font site 0's catalogue
  const catalogue = join(root, 'catalogue.json')
  writeFileSync(catalogue, '{"families":{"Inter":{"slug":"inter"},"WenKai":{"slug":"font1-wk"}}}')
  const font1 = 'https://font1.gladoffice.com/'
  const second = join(root, 'dist-font1')
  mkdirSync(join(second, 'font1-wk'), { recursive: true })
  writeFileSync(
    join(second, 'font1-wk', 'faces.json'),
    JSON.stringify({ ranges: [], faces: [{ weight: [400, 400], file: 'c.woff2' }] }),
  )
  writeFileSync(
    join(second, 'font1-wk', 'font.css'),
    `@font-face{font-family:"WenKai";src:url("${font1}font1-wk/c.woff2") format("woff2");}`,
  )
  writeFileSync(join(second, 'font1-wk', 'font1-wk-400.zip'), 'PK')
  const options = (number) => ({ manifest: catalogue, number })
  assert.deepEqual(fontStylesheetErrors('dist-font', site, base, options(0)), [])
  assert.deepEqual(fontStylesheetErrors('dist-font1', second, font1, options(1)), [])
  // a font1 family left on font0 is missing from font1
  assert.match(
    fontStylesheetErrors('dist-font1', site, font1, options(1)).join(),
    /dist-font1\/font1-wk\/font\.css is missing \(WenKai\)/,
  )
})
