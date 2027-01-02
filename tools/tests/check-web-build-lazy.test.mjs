// SPDX-License-Identifier: Apache-2.0
// The lazy-loading rules tools/check-web-build.mjs applies to every web build: parts that
// load on use stay out of the shell and out of each editor's and viewer's first open.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  checkModuleGraph,
  docsTextErrors,
  feature3dOffErrors,
  featureLivingOffErrors,
  featureSvgOffErrors,
  codeConvertErrors,
  unknownFileErrors,
  pictureFormatChecks,
  pictureLazyErrors,
  slidesConversionErrors,
  pdfPictureDecoderErrors,
  pictureBatchErrors,
  convertErrors,
  aiMarkErrors,
  versionHistoryErrors,
  pictureFirstOpen,
  imageEditorChecks,
  imageChunkErrors,
  PICTURE_FIRST_OPEN_BROTLI,
  IMAGE_EDITOR_BROTLI,
  FIRST_OPEN_MS,
  viewerChecks,
  VIEWER_FIRST_OPEN_BROTLI,
  decoderErrors,
  model3dLazyErrors,
  lightfieldLazyErrors,
  codeLayerLazyErrors,
  model3dViewerChecks,
  videoFirstOpenErrors,
  svgArtworkErrors,
  flyThroughLazyErrors,
  flyThroughRuntimeChecks,
  lazyShellPrecacheErrors,
} from '../check-web-build.mjs'

test("the tab's playback popover and Version history are in the shell precache, so they work offline", () => {
  const report = {
    modules: {
      'assets/index.js': ['/repo/apps/web/src/components/Header.svelte'],
      'assets/TabPlaybackPanel.js': ['/repo/apps/web/src/components/TabPlaybackPanel.svelte'],
      'assets/version-history.js': ['/repo/apps/web/src/versions/store.ts'],
    },
  }
  const both = ['assets/TabPlaybackPanel.js', 'assets/version-history.js']
  assert.deepEqual(lazyShellPrecacheErrors(report, ['index.html', 'assets/index.js', ...both]), [])
  assert.deepEqual(lazyShellPrecacheErrors(report, ['index.html', 'assets/index.js']), [
    "The tab's playback popover (assets/TabPlaybackPanel.js) is not in the shell precache",
    'Version history (assets/version-history.js) is not in the shell precache',
  ])
  // a Windows build: backslashes in the module ids and the file names
  const windows = {
    modules: {
      'assets\\TabPlaybackPanel.js': [
        'C:\\repo\\apps\\web\\src\\components\\TabPlaybackPanel.svelte',
      ],
      'assets\\version-history.js': ['C:\\repo\\apps\\web\\src\\versions\\store.ts'],
    },
  }
  assert.deepEqual(lazyShellPrecacheErrors(windows, both), [])
  assert.deepEqual(
    lazyShellPrecacheErrors(
      windows,
      both.map((file) => file.replace('/', '\\')),
    ),
    [],
  )
  assert.deepEqual(lazyShellPrecacheErrors({ modules: {} }, []), [
    "The tab's playback popover is in no chunk",
    'Version history is in no chunk',
  ])
})

test('Docs fails the build when its navigation pane, text-file, chart, shape-gallery or Ask AI parts enter the opening', () => {
  const parts = [
    '/r/apps/docs/src/renderer/navigation-session.ts',
    '/r/packages/docs-core/src/editor/nav-outline.ts',
    '/r/apps/docs/src/renderer/markdown-files.ts',
    '/r/apps/docs/src/renderer/html-import.ts',
    '/r/apps/docs/src/renderer/html-export.ts',
    '/r/apps/docs/src/renderer/markdown-keymap.ts',
    '/r/apps/docs/src/renderer/settle-elsewhere.ts',
    '/r/packages/docs-core/src/editor/settle-elsewhere.ts',
    '/r/packages/docs-core/src/editor/convert/save-patches.ts',
    '/r/apps/docs/src/web/markdown-session.ts',
    'C:\\r\\apps\\docs\\src\\web\\text-format-adapter.ts?transform',
    '/r/packages/docs-core/src/editor/protected-render/chart-svg.ts',
    '/r/packages/docs-core/src/editor/protected-render/chart-axes.ts',
    '/r/packages/docs-core/src/editor/protected-render/chart-plots.ts',
    '/r/packages/ui/src/shape-clip.ts',
    '/r/packages/ui/src/shape-library.ts',
    '/r/apps/docs/src/web-svelte/AiAskPopover.svelte',
    '/r/apps/docs/src/web-svelte/ContextMenu.svelte',
    '/r/packages/platform/src/agent-surface.ts',
    '/r/packages/platform/src/op-catalog.ts',
    '/r/apps/docs/src/renderer/ai/document-writing.ts',
    '/r/packages/docs-core/src/ai/protocol.ts',
    '/r/packages/docs-core/src/ai/protocol/context.ts',
    '/r/packages/docs-core/src/ai/doc-writer.ts',
    '/r/packages/docs-core/src/ai/tools/tool-helpers.ts',
    '/r/node_modules/buffer/index.js',
  ]
  const report = {
    modules: {
      'assets/docs.js': [
        '/r/apps/docs/src/renderer/nav-pane-pref.ts',
        '/r/packages/platform/src/document-edits.ts',
        '/r/packages/platform/src/op-check.ts',
      ],
      'assets/on-use.js': parts,
    },
    initialJavaScript: [],
    firstOpen: { docs: ['assets/docs.js'] },
  }
  assert.deepEqual(checkModuleGraph(report), [])
  report.firstOpen.docs.push('assets/on-use.js')
  assert.deepEqual(
    checkModuleGraph(report),
    parts.map((id) => `A part Docs loads on use entered Docs first open: ${id}`),
  )
})

test("no pdf-lib in docs-text's static closure", () => {
  const pdfLib = 'node_modules/pdf-lib/es/index.js'
  const pdfExport = '/r/apps/docs/src/web/pdf-export/index.ts'
  const report = {
    modules: {
      'assets/docs-text.js': ['apps/docs/src/web/markdown-session.ts'],
      'assets/chart.js': [
        'C:\\r\\packages\\docs-core\\src\\editor\\protected-render\\chart-svg.ts?transform',
      ],
      'assets/pdf-export.js': [pdfExport],
      'assets/pdf-lib.js': [pdfLib],
    },
  }
  const manifest = {
    text: { file: 'assets/docs-text.js', imports: ['shared'], dynamicImports: ['pdfExport'] },
    chart: { file: 'assets/chart.js' },
    shared: { file: 'assets/shared.js' },
    pdfExport: { file: 'assets/pdf-export.js', imports: ['pdfLib'] },
    pdfLib: { file: 'assets/pdf-lib.js' },
  }
  assert.deepEqual(docsTextErrors(report, manifest), [])
  manifest.shared.imports = ['pdfLib']
  manifest.chart.imports = ['pdfExport']
  assert.deepEqual(docsTextErrors(report, manifest), [
    `Docs' text and chart chunk assets/docs-text.js statically loads ${pdfLib}; pdf-lib loads only with the PDF export.`,
    `Docs' text and chart chunk assets/chart.js statically loads ${pdfExport}; pdf-lib loads only with the PDF export.`,
    `Docs' text and chart chunk assets/chart.js statically loads ${pdfLib}; pdf-lib loads only with the PDF export.`,
  ])
  delete report.modules['assets/docs-text.js']
  delete report.modules['assets/chart.js']
  assert.deepEqual(docsTextErrors(report, manifest), [])
})

test("the picture formats stay out of the image editor's first open", () => {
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

test("the library browser stays out of the image editor's first open", () => {
  const report = {
    modules: {
      'assets/picture.js': [
        '/r/packages/image-editor/src/ImageEditor.svelte',
        '/r/packages/image-editor/src/packs/library.ts',
      ],
      'assets/browser.js': ['/r/packages/image-editor/src/library/actions.ts'],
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
    assert.match(errors.join(), /first open: .*(library\/actions\.ts|picture-library\.ts)/)
  }
})

test("the agent surface stays out of the image editor's first open", () => {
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

test("the adjustments, the magnetic lasso and the shortcuts list stay out of the image editor's first open", () => {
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

test("the menus' rows, the other tools' options, the popups and the codec stay out of the image editor's first open", () => {
  const report = {
    modules: {
      'assets/picture.js': [
        '/r/packages/image-editor/src/ImageEditor.svelte',
        '/r/packages/image-editor/src/editor/HeadMenus.svelte',
        '/r/packages/image-editor/src/editor/OptionsBar.svelte',
        '/r/packages/image-editor/src/save-formats.ts',
      ],
      'assets/menu-rows.js': [
        '/r/packages/image-editor/src/editor/menu-rows.ts',
        '/r/packages/image-editor/src/editor/FeatherRow.svelte',
      ],
      'assets/tool-options.js': ['/r/packages/image-editor/src/editor/ToolOptions.svelte'],
      'assets/popups.js': ['/r/packages/image-editor/src/editor/PopupMenus.svelte'],
      'assets/codec.js': ['/r/packages/image-editor/src/codec.ts'],
    },
    firstOpen: { image: ['assets/picture.js'] },
  }
  assert.deepEqual(pictureLazyErrors(report), [])
  for (const [file, module] of [
    ['assets/menu-rows.js', /menu-rows\.ts.*FeatherRow\.svelte/],
    ['assets/tool-options.js', /ToolOptions\.svelte/],
    ['assets/popups.js', /PopupMenus\.svelte/],
    ['assets/codec.js', /src\/codec\.ts/],
  ]) {
    const errors = pictureLazyErrors({
      ...report,
      firstOpen: { image: ['assets/picture.js', file] },
    })
    assert.match(errors.join(), module)
  }
})

test('the image editor chunks in the built graph: context in the first open, long actions together, a chunk per late language', () => {
  const src = '/r/packages/image-editor/src/'
  const report = {
    modules: {
      'assets/ImageEditor.js': [`${src}ImageEditor.svelte`, `${src}editor/context.ts`],
      'assets/long-actions.js': [
        `${src}editor/long-actions.ts`,
        `${src}editor/modal-answer.ts`,
        `${src}editor/on-use.ts`,
        `${src}packs/on-use.ts`,
        `${src}paste.ts`,
        `${src}cutout.ts`,
        `${src}formats/PdfPage.svelte?svelte&type=style&lang.css`,
        `${src}formats/PdfPage.svelte`,
      ],
      'assets/image-late-de.js': [`${src}late/locales/de.ts`],
      'assets/image-late-zh-TW.js': [`${src}late/locales/zh-TW.ts`],
      'assets/strings.js': [`${src}late/strings.svelte.ts`, `${src}late/locales/en.ts`],
    },
    firstOpen: { image: ['assets/ImageEditor.js'] },
  }
  const late = ['de', 'zh-TW']
  assert.deepEqual(imageChunkErrors(report, late), [])
  // left to Rollup, the context module may leave the first open
  assert.match(
    imageChunkErrors({ ...report, firstOpen: { image: ['assets/other.js'] } }, late).join(),
    /editor\/context\.ts is not in the image editor's first open/,
  )
  // a long action in a chunk of its own, or not built at all
  const split = structuredClone(report)
  split.modules['assets/long-actions.js'] = split.modules['assets/long-actions.js'].filter(
    (id) => !id.endsWith('cutout.ts'),
  )
  assert.match(imageChunkErrors(split, late).join(), /cutout\.ts is not in the long-actions chunk/)
  split.modules['assets/cutout.js'] = [`${src}cutout.ts`]
  assert.match(imageChunkErrors(split, late).join(), /cutout\.ts is not in the long-actions chunk/)
  // all of them together in a shared chunk, or the picker's stylesheet without the picker
  const moved = structuredClone(report)
  moved.modules['assets/webcodecs-a1.js'] = moved.modules['assets/long-actions.js']
  delete moved.modules['assets/long-actions.js']
  assert.match(
    imageChunkErrors(moved, late).join(),
    /editor\/long-actions\.ts is not in the long-actions chunk/,
  )
  const styleOnly = structuredClone(report)
  styleOnly.modules['assets/long-actions.js'].pop()
  assert.match(
    imageChunkErrors(styleOnly, late).join(),
    /PdfPage\.svelte is not in the long-actions chunk/,
  )
  // two languages in one chunk, a language with another module, a language not built
  const shared = structuredClone(report)
  shared.modules['assets/image-late-de.js'].push(`${src}late/locales/zh-TW.ts`)
  delete shared.modules['assets/image-late-zh-TW.js']
  assert.match(imageChunkErrors(shared, late).join(), /late\/locales\/de\.ts shares/)
  const mixed = structuredClone(report)
  mixed.modules['assets/image-late-de.js'].push(`${src}late/strings.svelte.ts`)
  assert.match(imageChunkErrors(mixed, late).join(), /late\/locales\/de\.ts shares/)
  assert.match(
    imageChunkErrors(report, [...late, 'fr']).join(),
    /late\/locales\/fr\.ts is in no chunk/,
  )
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
  // every new kind opens within a modelled second (quality.md, First-open time); the 3D
  // editor, off in every Alpha build, gets its budget from its first build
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
    assert.ok(
      kind === 'scene3d' ? FIRST_OPEN_MS[kind] === undefined : FIRST_OPEN_MS[kind] <= 1000,
      kind,
    )
})

test('the hex viewer stays out of the shell and every other first open', () => {
  const report = viewerReport()
  report.modules['assets/hex.js'] = ['/r/packages/viewer-hex/src/index.ts']
  report.sizes.push({ file: 'assets/hex.js', brotli: 4 * 1024 })
  report.firstOpen.hex = ['assets/kit.js', 'assets/hex.js']
  const ok = viewerChecks(report)
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.sizes.hex, 4 * 1024)
  assert.ok(FIRST_OPEN_MS.hex <= 1000)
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

test("the full image editor's lazy parts stay out of the first open", () => {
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

test("the image editor's first open keeps its cap and the whole editor its budget", () => {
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
    sizes: [
      ...sizes.slice(0, 2),
      { file: 'assets/layers.js', brotli: IMAGE_EDITOR_BROTLI - 60 * 1024 + 1 },
    ],
  })
  assert.ok(big.errors.join().includes(`over its budget of ${IMAGE_EDITOR_BROTLI / 1024} KiB`))
})

test("the image editor's whole total counts one locale chunk, the largest", () => {
  const report = {
    sizes: [
      { file: 'assets/picture.js', brotli: 200 * 1024 },
      { file: 'assets/i18n.js', brotli: 10 * 1024 },
      { file: 'assets/de.js', brotli: 11 * 1024 },
      { file: 'assets/ja.js', brotli: 12 * 1024 },
      { file: 'assets/zh.js', brotli: 9 * 1024 },
    ],
    modules: {
      'assets/picture.js': ['/r/packages/image-editor/src/ImageEditor.svelte'],
      // English loads with the editor's own code and is always counted
      'assets/i18n.js': [
        '/r/packages/image-editor/src/i18n.ts',
        '/r/packages/image-editor/src/locales/en.ts',
      ],
      'assets/de.js': ['/r/packages/image-editor/src/locales/de.ts'],
      'assets/ja.js': ['/r/packages/image-editor/src/locales/ja.ts'],
      'assets/zh.js': ['C:\\r\\packages\\image-editor\\src\\locales\\zh.ts'],
    },
  }
  assert.equal(imageEditorChecks(report).sizes.editor, (200 + 10 + 12) * 1024)
})

test("the image library's and the late strings' locale chunks count one each, the largest", () => {
  const chunk = (dir, lang, brotli) => ({
    file: `assets/${dir}-${lang}.js`,
    brotli,
    module: `/r/packages/image-editor/src/${dir}/locales/${lang}.ts`,
  })
  const chunks = [
    { file: 'assets/picture.js', brotli: 1000, module: '/r/packages/image-editor/src/doc.ts' },
    chunk('library', 'de', 500),
    chunk('library', 'ja', 600),
    chunk('late', 'de', 1500),
    chunk('late', 'ja', 1400),
  ]
  const report = {
    sizes: chunks.map(({ file, brotli }) => ({ file, brotli })),
    modules: Object.fromEntries(chunks.map(({ file, module }) => [file, [module]])),
  }
  assert.equal(imageEditorChecks(report).sizes.editor, 1000 + 600 + 1500)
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
      'assets/fly-through-model.js': ['/r/packages/artboard/src/fly-through/model/live.ts'],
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
  // the 3D model fly-through's kind (fly-through.md, 3.2) is never in a first open either
  assert.deepEqual(
    model3dLazyErrors({
      ...report,
      firstOpen: {
        ...report.firstOpen,
        slides: ['assets/artboard.js', 'assets/fly-through-model.js'],
      },
    }),
    [
      'A part of the 3D model element loaded on use entered slides: /r/packages/artboard/src/fly-through/model/live.ts',
    ],
  )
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
        'packages/pdf2docx/src/glad/convert-pages.ts',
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
    /initial shell: packages\/pdf2docx\/src\/glad\/convert-pages\.ts/,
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
      'assets/unknown-file.js': [
        '/r/apps/web/src/unknown-file.ts',
        '/r/apps/web/src/hyperframes.ts',
      ],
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
  assert.match(errors, /HyperFrames check entered the docs first open: .*hyperframes\.ts/)
  assert.doesNotMatch(errors, /hex first open/)
})

test("the picture decoder stays out of the PDF editor's first open", () => {
  const report = {
    modules: {
      // PDFium is the PDF editor's own engine, although the image editor also loads it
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
      'assets/batch-run.js': ['/r/packages/image-editor/src/batch/batch.ts'],
    },
    firstOpen: { image: ['assets/picture.js'] },
  }
  assert.deepEqual(pictureBatchErrors(report, { opening: { image: ['assets/picture.js'] } }), [])
  const inPicture = pictureBatchErrors(report, {
    opening: { image: ['assets/picture.js', 'assets/batch.js'] },
  })
  assert.match(inPicture.join('\n'), /image first open: .*src\/batch\/BatchDialog\.svelte/)
  report.firstOpen.image.push('assets/batch.js')
  report.initialJavaScript.push({ file: 'assets/batch-run.js' })
  const errors = pictureBatchErrors(report)
  assert.equal(errors.length, 2)
  assert.match(errors.join('\n'), /initial shell: .*src\/batch\/batch\.ts/)
})

test('Batch convert loads with its page, never in the shell or a first open', () => {
  const report = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    modules: {
      'assets/index.js': ['/r/apps/web/src/main.ts'],
      'assets/convert.js': [
        '/r/apps/web/src/convert/runner.ts',
        '/r/packages/platform/src/recipes.ts',
        '/r/apps/web/src/hidden-editor.ts',
        '/r/packages/platform/src/conversions.json',
      ],
      'assets/office-pdf.js': ['/r/apps/web/src/office-pdf.ts', '/r/apps/web/src/hidden-editor.ts'],
      'assets/browser.js': ['/r/node_modules/fflate/esm/browser.js'],
      'assets/docs.js': ['/r/apps/docs/src/web/index.ts'],
    },
    // an editor that zips in its first open (Design, Slides) may hold fflate
    firstOpen: { docs: ['assets/docs.js'], slides: ['assets/browser.js'] },
  }
  assert.deepEqual(convertErrors(report, { onUse: { docs: ['assets/office-pdf.js'] } }), [])
  const inDocs = convertErrors(report, {
    opening: { docs: ['assets/docs.js', 'assets/convert.js'] },
  })
  assert.equal(inDocs.length, 4)
  assert.match(inDocs.join('\n'), /runner entered the docs first open: .*convert\/runner\.ts/)
  assert.match(inDocs.join('\n'), /conversion table entered the docs first open/)
  report.initialJavaScript.push({ file: 'assets/browser.js' }, { file: 'assets/office-pdf.js' })
  const errors = convertErrors(report)
  assert.deepEqual(errors, [
    'The hidden editor host entered the initial shell: /r/apps/web/src/hidden-editor.ts',
    'fflate entered the initial shell: /r/node_modules/fflate/esm/browser.js',
  ])
})

test("the AI mark and its tooltip dictionaries stay out of every editor's first open", () => {
  const file = 'assets/shared.js'
  for (const id of [
    'packages/ui/src/ai-mark.ts',
    'packages/ui/src/svelte/AiMark.svelte',
    'packages/ui/src/ai-mark-locales/en.ts',
  ]) {
    const report = { modules: { [file]: [id] }, firstOpen: { docs: [file] } }
    const preload = { opening: { slides: [file] } }
    assert.deepEqual(aiMarkErrors(report, preload), [
      `The AI mark entered the docs first open: ${id}`,
      `The AI mark entered the slides first open: ${id}`,
    ])
  }
})

test("the AI mark stays out of the idle preload's likely and on-use lists", () => {
  const id = 'packages/ui/src/svelte/AiMark.svelte'
  const report = {
    modules: {
      'assets/AiMark.js': [id],
      'assets/review.js': ['apps/docs/src/web-svelte/Review.svelte'],
    },
  }
  // a chunk that only imports the mark on use is no preload of it
  const clean = { likely: { docs: ['assets/review.js'] }, onUse: { docs: ['assets/review.js'] } }
  assert.deepEqual(aiMarkErrors(report, clean), [])
  const preload = {
    likely: { sheets: ['assets/AiMark.js'] },
    onUse: { docs: ['assets/AiMark.js'] },
  }
  assert.deepEqual(aiMarkErrors(report, preload), [
    `The AI mark entered the sheets likely preload: ${id}`,
    `The AI mark entered the docs on-use preload: ${id}`,
  ])
})

test('version history loads on use, never in the shell or a first open', () => {
  // docs/spec/version-history.md, Code and budgets
  const report = {
    initialJavaScript: [{ file: 'assets/index.js' }],
    modules: {
      'assets/index.js': ['/r/apps/web/src/main.ts', '/r/apps/web/src/content-digest.ts'],
      'assets/version-history.js': [
        '/r/apps/web/src/versions/store.ts',
        '/r/apps/web/src/versions/actions.ts',
        '/r/apps/web/src/components/VersionHistoryDialog.svelte',
      ],
      'assets/docs.js': ['/r/apps/docs/src/web/index.ts'],
    },
    firstOpen: { docs: ['assets/docs.js'] },
  }
  assert.deepEqual(versionHistoryErrors(report), [])
  const inDocs = versionHistoryErrors(report, {
    opening: { docs: ['assets/docs.js', 'assets/version-history.js'] },
  })
  assert.deepEqual(inDocs, [
    'Version history entered the docs first open: /r/apps/web/src/versions/store.ts',
  ])
  report.initialJavaScript.push({ file: 'assets/version-history.js' })
  assert.match(versionHistoryErrors(report).join('\n'), /Version history entered the initial shell/)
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

test('a build with 3D off holds no 3D editor module but may hold the model library browser; a build with 3D on may', () => {
  const modules = {
    'assets/a.js': ['/repo/apps/scene3d/src/index.ts'],
    'assets/b.js': [
      '/repo/apps/scene3d/src/library/scenes.ts',
      '/repo/packages/viewer-model/src/index.ts',
    ],
    // the library's browser, for the 3D model element and the 3D model fly-through (fly-through.md, 3.2)
    'assets/library.js': [
      '/repo/apps/scene3d/src/library/pick.ts',
      '/repo/apps/scene3d/src/library/browser.ts',
      '/repo/apps/scene3d/src/library/LibraryBrowser.svelte',
      '/repo/apps/scene3d/src/i18n.ts',
      '/repo/apps/scene3d/src/locales/de.ts',
      '/repo/packages/model-library/src/catalogue.ts',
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
  assert.equal(featureSvgOffErrors({ featureSvg: false, modules }).length, 2)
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
          // the library dialog's asset file fetch (libraries.md)
          '/repo/apps/web/src/svg-assets.ts',
        ],
      },
    }),
    [],
  )
})

test('a build with Living Photo off holds no living runtime, analysis, brush or panel but keeps its model', () => {
  const modules = {
    'assets/a.js': [
      '/repo/packages/living-photo/src/runtime.ts',
      '/repo/packages/living-photo/src/analyse/index.ts',
    ],
    'assets/b.js': [
      '/repo/packages/living-photo/src/brush.ts',
      '/repo/packages/artboard/src/components/panels/living/LivingPanel.svelte',
    ],
  }
  assert.equal(featureLivingOffErrors({ featureLiving: false, modules }).length, 4)
  assert.deepEqual(featureLivingOffErrors({ featureLiving: true, modules }), [])
  assert.deepEqual(
    featureLivingOffErrors({
      featureLiving: false,
      modules: {
        'assets/c.js': [
          '/repo/packages/living-photo/src/index.ts',
          '/repo/packages/living-photo/src/clean.ts',
          '/repo/packages/living-photo/src/plan.ts',
          '/repo/packages/artboard/src/animation/living-still.ts',
        ],
      },
    }),
    [],
  )
})

test("a light field's drawing stays out of every first open", () => {
  // video.md, 14 (Budgets): the element's picture, the stage and the export load it with import()
  const report = {
    initialJavaScript: [{ file: 'assets/shell.js' }],
    modules: {
      'assets/shell.js': ['/r/apps/web/src/main.ts'],
      'assets/artboard.js': [
        '/r/packages/artboard/src/lightfield/LightFieldBody.svelte',
        '/r/packages/artboard/src/lightfield/poster.ts',
        '/r/packages/artboard/src/lightfield/params.ts',
      ],
      'assets/timeline.js': ['/r/packages/artboard/src/components/video/Timeline.svelte'],
      'assets/field-draw.js': [
        '/r/packages/artboard/src/lightfield/draw.ts',
        '/r/packages/artboard/src/lightfield/forms.ts',
      ],
      'worker:assets/video.worker.js': [
        '/r/packages/artboard/src/video/stage-lightfield.ts',
        '/r/packages/artboard/src/lightfield/draw.ts',
      ],
    },
    firstOpen: { design: ['assets/artboard.js'], slides: ['assets/artboard.js'], docs: [] },
  }
  assert.deepEqual(lightfieldLazyErrors(report), [])
  for (const kind of ['design', 'slides'])
    assert.deepEqual(
      lightfieldLazyErrors({
        ...report,
        firstOpen: { ...report.firstOpen, [kind]: ['assets/artboard.js', 'assets/field-draw.js'] },
      }),
      [
        `A part of the light field's drawing loaded on use entered ${kind}: /r/packages/artboard/src/lightfield/draw.ts`,
        `A part of the light field's drawing loaded on use entered ${kind}: /r/packages/artboard/src/lightfield/forms.ts`,
      ],
    )
  // a video's first open: the chunks holding the timeline and its stage
  const video = lightfieldLazyErrors({
    ...report,
    modules: {
      ...report.modules,
      'assets/timeline.js': [
        '/r/packages/artboard/src/components/video/Timeline.svelte',
        '/r/packages/artboard/src/lightfield/draw.ts',
      ],
    },
  })
  assert.deepEqual(video, [
    "A part of the light field's drawing loaded on use entered video: /r/packages/artboard/src/lightfield/draw.ts",
  ])
})

test('the code layer loads on use: only its body is in a first open', () => {
  const report = {
    modules: {
      'assets/artboard.js': [
        '/r/packages/artboard/src/code/CodeBody.svelte',
        '/r/packages/artboard/src/code/context.ts',
        '/r/packages/artboard/src/code/glad.ts',
      ],
      'assets/code-layer.js': [
        '/r/packages/artboard/src/code/CodeLive.svelte',
        '/r/packages/artboard/src/code/runner.ts',
        '/r/packages/artboard/src/code/trust.svelte.ts',
      ],
    },
    firstOpen: { design: ['assets/artboard.js'], slides: ['assets/artboard.js'], docs: [] },
  }
  assert.deepEqual(codeLayerLazyErrors(report), [])
  const errors = codeLayerLazyErrors({
    ...report,
    firstOpen: { ...report.firstOpen, slides: ['assets/artboard.js', 'assets/code-layer.js'] },
  })
  assert.equal(errors.length, 3)
  assert.match(errors[0], /the code layer loaded on use entered slides: .*CodeLive\.svelte/)
})

test('the fly-through modules are imported only on use', () => {
  const S = '/r/packages/artboard/src'
  const report = {
    modules: {
      'assets/artboard.js': [
        // the reader and writer, the hosts' shot and the names load with the editor
        `${S}/fly-through/sanitize.ts`,
        `${S}/fly-through/edit.ts`,
        `${S}/fly-through/shot.ts`,
        `${S}/fly-through/names.ts`,
        `${S}/types-fly-through.ts`,
      ],
      'assets/fly-through.js': [
        `${S}/components/canvas/FlyThroughBackdrop.svelte`,
        `${S}/fly-through/still.ts`,
        `${S}/fly-through/strip/index.ts`,
      ],
    },
    initialJavaScript: [{ file: 'assets/artboard.js' }],
    firstOpen: { slides: ['assets/artboard.js'], design: ['assets/artboard.js'] },
  }
  assert.deepEqual(flyThroughLazyErrors(report), [])
  for (const id of [
    `${S}/fly-through/play.ts`,
    `${S}/fly-through/load.ts`,
    `${S}/fly-through/strip/index.ts`,
    `${S}/fly-through/site/runtime.ts`,
    `${S}/components/fly-through/kind-panels.ts`,
    `${S}/components/canvas/FlyThroughBackdrop.svelte`,
    `${S}/components/show/FlyThroughShow.svelte`,
    `${S}/agent/fly-through-ops.ts`,
  ]) {
    const errors = flyThroughLazyErrors({
      ...report,
      modules: { ...report.modules, 'assets/artboard.js': [id] },
    })
    assert.ok(
      errors.some((e) => e.includes('the fly-through') && e.includes(id)),
      `${id} must load on use`,
    )
  }
})

test('the fly-through runtimes stay within their budgets', () => {
  const site = (kind) => `/r/packages/artboard/src/fly-through/site/${kind}.ts`
  const report = {
    modules: {
      'worker:assets/strip-a.js': [site('strip'), '/r/packages/artboard/src/fly-through/play.ts'],
      'worker:assets/road-b.js': [site('road')],
      'worker:assets/model-c.js': [site('model'), '/r/node_modules/three/build/three.core.js'],
      'worker:assets/space-d.js': [site('space')],
      'worker:assets/space-3d-e.js': [
        site('space-3d'),
        '/r/node_modules/three/build/three.core.js',
      ],
      'worker:assets/canvas-d.js': [site('canvas')],
      'worker:assets/fixed-f.js': [site('fixed')],
      'worker:assets/layers-g.js': [site('layers')],
    },
    sizes: [
      { file: 'assets/strip-a.js', brotli: 20 * 1024 },
      { file: 'assets/road-b.js', brotli: 30 * 1024 },
      { file: 'assets/model-c.js', brotli: 150 * 1024 },
      { file: 'assets/space-d.js', brotli: 30 * 1024 },
      { file: 'assets/space-3d-e.js', brotli: 210 * 1024 },
      { file: 'assets/canvas-d.js', brotli: 6 * 1024 },
      { file: 'assets/fixed-f.js', brotli: 5 * 1024 },
      { file: 'assets/layers-g.js', brotli: 6 * 1024 },
    ],
  }
  assert.deepEqual(flyThroughRuntimeChecks(report), {
    errors: [],
    sizes: {
      strip: 20 * 1024,
      road: 30 * 1024,
      model: 150 * 1024,
      space: 30 * 1024,
      'space-3d': 210 * 1024,
      canvas: 6 * 1024,
      fixed: 5 * 1024,
      layers: 6 * 1024,
    },
  })
  // the 3D space's runtime may hold three.js; the plain one may not
  const plain = flyThroughRuntimeChecks({
    ...report,
    modules: {
      ...report.modules,
      'worker:assets/space-d.js': [site('space'), '/r/node_modules/three/build/three.core.js'],
    },
  })
  assert.match(plain.errors.join(), /space fly-through runtime holds three\.js/)
  // the canvas runtime stays within 8 KiB (docs/spec/fly-through.md, 10.5)
  const canvas = flyThroughRuntimeChecks({
    ...report,
    sizes: [...report.sizes.slice(0, 3), { file: 'assets/canvas-d.js', brotli: 9 * 1024 }],
  })
  assert.match(
    canvas.errors.join(),
    /canvas fly-through runtime is 9\.0 KiB Brotli, over its budget of 8 KiB/,
  )
  // the fixed camera runtime stays within 8 KiB (docs/spec/fly-through.md, 13.5)
  const fixed = flyThroughRuntimeChecks({
    ...report,
    sizes: [...report.sizes.slice(0, 6), { file: 'assets/fixed-f.js', brotli: 9 * 1024 }],
  })
  assert.match(
    fixed.errors.join(),
    /fixed fly-through runtime is 9.0 KiB Brotli, over its budget of 8 KiB/,
  )
  const big = flyThroughRuntimeChecks({
    ...report,
    sizes: [...report.sizes.slice(1), { file: 'assets/strip-a.js', brotli: 25 * 1024 }],
  })
  assert.match(
    big.errors.join(),
    /strip fly-through runtime is 25\.0 KiB Brotli, over its budget of 24 KiB/,
  )
  const three = flyThroughRuntimeChecks({
    ...report,
    modules: {
      ...report.modules,
      'worker:assets/road-b.js': [site('road'), '/r/node_modules/three/build/three.core.js'],
    },
  })
  assert.match(three.errors.join(), /road fly-through runtime holds three\.js/)
  const decoders = flyThroughRuntimeChecks({
    ...report,
    modules: {
      ...report.modules,
      'worker:assets/model-c.js': [
        site('model'),
        '/r/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js',
        '/r/node_modules/three/examples/jsm/loaders/KTX2Loader.js',
      ],
    },
  })
  assert.match(
    decoders.errors.join(),
    /model fly-through runtime holds the glTF decoders \(meshopt_decoder\.module\.js, KTX2Loader\.js\)/,
  )
  const onPage = flyThroughRuntimeChecks({
    ...report,
    modules: { ...report.modules, 'assets/artboard.js': [site('strip')] },
  })
  assert.match(onPage.errors.join(), /assets\/artboard\.js bundles the strip fly-through runtime/)
  assert.match(flyThroughRuntimeChecks({ modules: {} }).errors.join(), /No chunk of the strip/)
  // the road's light field drawing split into a chunk of its own: the export never writes it
  const split = flyThroughRuntimeChecks({
    ...report,
    workerImports: { 'worker:assets/road-b.js': ['assets/draw-BaWNut7X.js'] },
  })
  assert.match(
    split.errors.join(),
    /road fly-through runtime worker:assets\/road-b\.js loads other chunks \(assets\/draw-BaWNut7X\.js\)/,
  )
  assert.deepEqual(
    flyThroughRuntimeChecks({ ...report, workerImports: { 'worker:assets/road-b.js': [] } }).errors,
    [],
  )
})

test('both space website runtimes link the board helper within their existing budgets', () => {
  const runtime = (kind) => `/r/packages/artboard/src/fly-through/site/${kind}.ts`
  const kinds = {
    strip: 24,
    road: 40,
    model: 200,
    space: 40,
    'space-3d': 220,
    canvas: 8,
    fixed: 8,
    layers: 8,
  }
  const board = runtime('boards')
  const three = '/r/node_modules/three/build/three.core.js'
  const hasSpaceBoards = (kind) => {
    const entry = new URL(
      `../../packages/artboard/src/fly-through/site/${kind}.ts`,
      import.meta.url,
    )
    const source = readFileSync(entry, 'utf8')
    return (
      /import\s*\{\s*siteBoards\s*\}\s*from\s*['"]\.\/boards['"]/.test(source) &&
      new RegExp(
        `startFlyThrough\\(\\s*kind,\\s*linkedLayers,\\s*['"]${kind}['"],\\s*document,\\s*siteBoards,?\\s*\\)`,
      ).test(source)
    )
  }
  const modules = Object.fromEntries(
    Object.keys(kinds).map((kind) => [
      `worker:assets/${kind}.js`,
      [
        runtime(kind),
        ...(kind === 'road' || (kind.startsWith('space') && hasSpaceBoards(kind)) ? [board] : []),
        ...(kind === 'model' || kind === 'space-3d' ? [three] : []),
      ],
    ]),
  )
  const sizes = Object.entries(kinds).map(([kind, cap]) => ({
    file: `assets/${kind}.js`,
    brotli: cap * 1024,
  }))
  assert.deepEqual(flyThroughRuntimeChecks({ modules, sizes }).errors, [])
  const over = sizes.map((s) => ({
    ...s,
    brotli: s.brotli + Number(s.file === 'assets/space.js' || s.file === 'assets/space-3d.js'),
  }))
  const { errors } = flyThroughRuntimeChecks({ modules, sizes: over })
  assert.equal(errors.length, 2)
  assert.match(errors[0], /space fly-through runtime .* over its budget of 40 KiB/)
  assert.match(errors[1], /space-3d fly-through runtime .* over its budget of 220 KiB/)
  for (const kind of ['space', 'space-3d'])
    assert.ok(
      modules[`worker:assets/${kind}.js`].includes(board),
      `${kind} must wire the site board helper`,
    )
})
