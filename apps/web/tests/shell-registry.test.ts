// SPDX-License-Identifier: Apache-2.0
// The shell registry (docs/spec/architecture.md, Shell registry).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { EditorKind } from '@gladoffice/platform'
import { FEATURE_3D, FEATURE_SVG } from '@gladoffice/platform/features'
import { homeCardRegistry, homePageCards, kindBuild, kindRegistry } from '../src/shell-registry'
import {
  editorKinds,
  fileKind,
  isViewer,
  listEditorKinds,
  listHomeCategories,
  viewerKinds,
} from '../src/file-kind'
import { newCardRoute, newRoute } from '../src/new-links'
import { listHomeCards } from '../src/home-layout'
import { pageEditors } from '../src/page-editors'
import { en } from '../src/i18n/en'
import { fileTile } from '../src/icons'

const kinds = Object.keys(kindRegistry) as EditorKind[]
const entry = (kind: EditorKind) =>
  kindRegistry[kind] as (typeof kindRegistry)[EditorKind] & {
    feature?: '3d' | 'svg'
    newTypes?: string[]
    viewer?: true
  }

it('every document kind is one registry entry read by the routes, Home and the build checks', async () => {
  // one entry per kind, in the editors' order, with its build data
  expect(Object.keys(kindBuild)).toEqual(kinds)
  expect(listEditorKinds(true, true)).toEqual(kinds)
  expect(listEditorKinds(false, false)).toEqual(kinds.filter((kind) => !entry(kind).feature))
  expect(editorKinds).toEqual(listEditorKinds(FEATURE_3D, FEATURE_SVG))

  // each declared type names one kind, and fileKind reads it
  const mimes = kinds.flatMap((kind) => entry(kind).mimeTypes.map((mime) => [mime, kind]))
  expect(new Set(mimes.map(([mime]) => mime)).size).toBe(mimes.length)
  for (const [mime, kind] of mimes)
    expect(fileKind('file', mime)).toBe(kind === 'svg' && !FEATURE_SVG ? 'code' : kind)

  // the viewers: each but the hex view has a new link to it, nothing else has one
  for (const kind of kinds) {
    expect(isViewer(kind)).toBe(!!entry(kind).viewer)
    expect(!!entry(kind).newTypes).toBe(!!entry(kind).viewer && kind !== 'hex')
  }
  expect(viewerKinds).toEqual(kinds.filter((kind) => entry(kind).newTypes))
  for (const kind of viewerKinds)
    for (const type of entry(kind).newTypes!)
      expect(newRoute(`new/${type}`)?.target?.category).toBe(kind)

  // the loaders: page kinds in page-editors.ts, islands in editor-runtime.ts
  expect(Object.keys(pageEditors).sort()).toEqual(
    editorKinds.filter((kind) => kindBuild[kind].mount === 'page').sort(),
  )
  const runtime = readFileSync(new URL('../src/editor-runtime.ts', import.meta.url), 'utf8')
  for (const kind of kinds.filter((kind) => kindBuild[kind].mount === 'island')) {
    const source = kindBuild[kind].source
      // the Design and Slides island's entry is the shell's own (artboard-island.ts)
      .replace(/^\/apps\/web\/src\//, './')
      .replace(/^\/apps\//, '../../')
      .replace(/^\/packages\//, '../../../packages/')
    expect(runtime).toContain(`'${source}'`)
  }

  // Home: every card opens an editor that makes documents, has its link, words and tile
  const ids = homeCardRegistry.map(({ id }) => id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(listHomeCategories(true, true, true).map(({ id }) => id)).toEqual(ids)
  expect(listHomeCategories(false, false, false).map(({ id }) => id)).toEqual(
    homeCardRegistry.filter((card) => !('feature' in card)).map(({ id }) => id),
  )
  // an entry with a `page` is on that page, not a card (docs/spec/viewers.md, Shell)
  const onPage = homeCardRegistry.flatMap((card) => ('page' in card ? [[card.id, card.page]] : []))
  expect(onPage).toEqual([['subtitles', 'viewers']])
  expect(listHomeCards(true, true, true)).toEqual([
    ...ids.filter((id) => id !== 'subtitles'),
    'viewers',
    'tools',
  ])
  const words = en as Record<string, string>
  for (const card of homeCardRegistry) {
    expect(kinds).toContain(card.kind)
    expect(isViewer(card.kind)).toBe(false)
    expect(newCardRoute(card.id as never)).toBe(`#/new/${card.newTypes[0]![0]}`)
    for (const [type, format] of card.newTypes)
      expect(newRoute(`new/${type}`, true, true, true)?.target).toEqual({
        category: card.id,
        ...(format ? { format } : {}),
      })
    if ('feature' in card)
      expect(newRoute(`new/${card.newTypes[0]![0]}`, false, false, false)).toEqual({})
    for (const key of [
      `label_${card.id}`,
      `action_${card.id}`,
      ...('page' in card ? [] : [`description_${card.id}`]),
    ])
      expect(words[key], key).toBeTruthy()
    expect(fileTile(card.id)).not.toContain('undefined')
  }

  // the build check reads each kind's budgets
  const check = await import('../../../tools/check-web-build.mjs')
  expect(Object.keys(check.FIRST_OPEN_MS)).toEqual(kinds)
  for (const kind of kinds)
    expect(check.VIEWER_FIRST_OPEN_BROTLI[kind]).toBe(
      'firstOpenBrotli' in kindBuild[kind] ? kindBuild[kind].firstOpenBrotli : undefined,
    )
})

it('the page cards are registry entries', async () => {
  // docs/spec/shell.md, Tools card: Other viewers/editors, then Tools
  expect(homePageCards.map(({ id, route, icon }) => [id, route, icon])).toEqual([
    ['content', '#/content', 'newspaper'],
    ['viewers', '#/viewers', 'eye'],
    ['tools', '#/tools', 'wrench'],
  ])
  const words = en as Record<string, string>
  for (const card of homePageCards) {
    for (const key of [`label_${card.id}`, `description_${card.id}`])
      expect(words[key], key).toBeTruthy()
    expect(fileTile(card.id)).toContain(`file-tile ${card.id}`)
    expect(fileTile(card.id)).not.toContain('undefined')
  }
  // nothing else names them one by one: Home, the layout, the palette and the shell read the list
  for (const file of [
    'components/Home.svelte',
    'home-layout.ts',
    'components/CommandPalette.svelte',
    'App.svelte',
  ]) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
    expect(source, file).not.toMatch(/['"](viewers|content)['"]|VIEWERS_ROUTE|openViewersPage/)
  }
})

// docs/spec/architecture.md, Chunk grouping rules (rule 1: a part an offline copy needs is in a list)
it('editor-preload.json keeps Record melody and Transpose for a first offline use of Music', () => {
  const rules = kindBuild.music.onUseAfterOpen ?? []
  for (const id of [
    '/repo/apps/music/src/hum/HumRecord.svelte',
    '/repo/apps/music/src/MidiInput.svelte',
    '/repo/apps/music/src/Transpose.svelte',
  ])
    expect(
      rules.some(({ module }) => module.test(id)),
      id,
    ).toBe(true)
})

it("editor-preload.json keeps Code & Text's and Audio's shortcuts lists on use, not while idle", () => {
  const matches = (rules: readonly { module: RegExp }[] | undefined, id: string) =>
    (rules ?? []).some(({ module }) => module.test(id))
  for (const kind of ['code', 'audio'] as const) {
    const id = `/repo/apps/${kind}/src/ShortcutsList.svelte`
    expect(matches(kindBuild[kind].onUseAfterOpen, id), kind).toBe(true)
    expect(matches(kindBuild[kind].likelyAfterOpen, id), kind).toBe(false)
  }
})

it("what runs the AI's text ops is out of Code's first open and kept for a first offline use", () => {
  const source = (name: string) =>
    readFileSync(new URL(`../../code/src/agent/${name}.ts`, import.meta.url), 'utf8')
  for (const name of ['surface', 'tools', 'text-ops'])
    expect(source(name), name).not.toMatch(
      /^(?:import|export|\}) (?!type )[^\n]*'(?:\.\/text-apply|@gladoffice\/tools-core\/[^']*)'/m,
    )
  const id = '/repo/apps/code/src/agent/text-apply.ts'
  expect(kindBuild.code.onUseAfterOpen?.some(({ module }) => module.test(id))).toBe(true)
})

// docs/spec/fly-through.md, 7 (Offline)
it('what a fly-through loads to be drawn or exported is kept for a first offline use, but for WebGL', () => {
  const root = new URL('../../../', import.meta.url)
  const lightField = 'packages/artboard/src/lightfield/draw.ts'
  const webgl = ['space/webgl', 'space/bodies/maps', 'model/live']
  const loaders = ['load', 'load-art', 'shot', 'pptx', 'canvas/pptx', 'road/index', 'space/index']
  const parts = [...loaders, 'model/layer'].flatMap((name) => {
    const file = new URL(`packages/artboard/src/fly-through/${name}.ts`, root)
    const source = readFileSync(file, 'utf8').replaceAll(/typeof import\([^)]*\)/g, '')
    return [...source.matchAll(/import\('(\.[^']+)'\)/g)].map(([, path]) =>
      new URL(`${path}.ts`, file).href.slice(root.href.length),
    )
  })
  expect(parts).toContain(lightField)
  const own = (name: string) => `packages/artboard/src/fly-through/${name}.ts`
  expect(parts).toEqual(expect.arrayContaining([...webgl, 'slide-faces', 'fixed/index'].map(own)))
  for (const kind of ['design', 'slides'] as const)
    for (const part of parts)
      expect(
        kindBuild[kind].onUseAfterOpen!.some(({ module }) => module.test(`/repo/${part}`)),
        `${kind}: ${part}`,
      ).toBe(!webgl.map(own).includes(part))
})

it("editor-preload.json lists the website parts for design and not for slides, and Docs' text parts as likely", () => {
  const matches = (rules: readonly { module: RegExp }[] | undefined, id: string) =>
    (rules ?? []).some(({ module }) => module.test(id))
  for (const part of [
    'panels/StandardPagesBlock',
    'panels/GeneratedBadge',
    'panels/SiteAddMenu',
    'dialogs/PostDetailsDialog',
  ]) {
    const id = `/repo/packages/artboard/src/components/${part}.svelte`
    expect(matches(kindBuild.design.onUseAfterOpen, id), part).toBe(true)
    expect(matches(kindBuild.slides.onUseAfterOpen, id), part).toBe(false)
  }
  // a first offline PowerPoint save finds what cuts its photos' camera data
  for (const kind of ['design', 'slides'] as const)
    expect(
      matches(
        kindBuild[kind].onUseAfterOpen,
        '/repo/packages/artboard/src/export/picture-metadata.ts',
      ),
    ).toBe(true)
  // an AI on this computer translates offline: the finished copy of a deck must open
  expect(matches(kindBuild.slides.onUseAfterOpen, '/repo/packages/artboard/src/pptx/copy.ts')).toBe(
    true,
  )
  // the first page-turning wheel finds its pager cached in both
  for (const kind of ['design', 'slides'] as const)
    expect(matches(kindBuild[kind].onUseAfterOpen, '/repo/packages/ui/src/wheel-zoom.ts')).toBe(
      true,
    )
  for (const id of [
    '/repo/packages/docs-core/src/editor/protected-render/chart-svg.ts',
    '/repo/apps/docs/src/renderer/html-export.ts',
    '/repo/apps/docs/src/web/pdf-export/render.ts',
    // the right-click menu, out of the first open but fetched while idle
    '/repo/apps/docs/src/web-svelte/ContextMenu.svelte',
  ])
    expect(matches(kindBuild.docs.likelyAfterOpen, id), id).toBe(true)
  // Sheets' first offline Print, Export as PDF or Page Layout command finds its code cached
  expect(
    matches(
      kindBuild.sheets.likelyAfterOpen,
      '/repo/apps/sheets/src/renderer/page-layout-actions.ts',
    ),
  ).toBe(true)
  // the SVG editor's onion skin and motion paths load on first use, offline too
  expect(matches(kindBuild.svg.onUseAfterOpen, '/repo/apps/svg/src/anim-overlay/index.ts')).toBe(
    true,
  )
  // and so does the Bones panel with the motion library (svg-asset-library.md, 10)
  expect(matches(kindBuild.svg.onUseAfterOpen, '/repo/apps/svg/src/library/motion.ts')).toBe(true)
  // a first offline colour pick finds the palette and the More Colors square cached
  for (const kind of [
    'docs',
    'sheets',
    'slides',
    'design',
    'pdf',
    'image',
    'svg',
    'scene3d',
  ] as const)
    for (const id of ['svelte/ColorPicker.svelte', 'svelte/MoreColorsPanel.svelte'])
      expect(matches(kindBuild[kind].onUseAfterOpen, `/repo/packages/ui/src/${id}`), kind).toBe(
        true,
      )
})

it("editor-preload.json keeps a PSD's and a TIFF's readers, the picture encoders and the viewers' Save As writers on use, not their strings", () => {
  const matches = (rules: readonly { module: RegExp }[] | undefined, id: string) =>
    (rules ?? []).some(({ module }) => module.test(id))
  for (const part of ['psd', 'tiff', 'png-indexed', 'webp-lossless', 'avif-encode'])
    expect(
      matches(
        kindBuild.image.workerPartsOnUse,
        `/repo/packages/image-editor/src/formats/${part}.ts`,
      ),
      part,
    ).toBe(true)
  // the DjVu worker's decoder, which it loads with the first DjVu file
  expect(matches(kindBuild.paged.workerPartsOnUse, '/repo/packages/djvu/src/index.ts')).toBe(true)
  // what the PDFium worker loads with its first operation and the assistant's first redaction
  for (const id of [
    'app/document/operations',
    'engine/pdfdoc/page-tools-redaction',
    'engine/pdfium/decorate',
  ])
    expect(matches(kindBuild.pdf.workerPartsOnUse, `/repo/apps/pdf/src/${id}.ts`), id).toBe(true)
  // Save As' options card, which asks a JPEG's, a WebP's or an AVIF's quality first
  for (const id of ['layers/psd', 'formats/save-options', 'formats/ask-options'])
    expect(
      matches(kindBuild.image.onUseAfterOpen, `/repo/packages/image-editor/src/${id}.ts`),
      id,
    ).toBe(true)
  for (const [kind, id] of [
    ['ebook', 'packages/ebook/src/convert/docx.ts'],
    ['ebook', 'packages/markdown-docx/src/docx.ts'],
    ['ebook', 'node_modules/pdf-lib/es/index.js'],
    ['archive', 'packages/viewer-archive/src/sevenzip.ts'],
    ['font', 'packages/viewer-font/src/woff2-write.ts'],
    ['email', 'packages/viewer-email/src/eml-write.ts'],
    ['calendar', 'packages/viewer-calendar/src/xlsx.ts'],
    ['notebook', 'packages/viewer-notebook/src/py.ts'],
    ['video', 'packages/viewer-video/src/encode.ts'],
    ['model', 'packages/viewer-model/src/reader.ts'],
    ['paged', 'packages/djvu/src/index.ts'],
    ['cad', 'packages/viewer-cad/src/pdf.ts'],
    ['hex', 'packages/viewer-hex/src/reader.ts'],
  ] as const) {
    const entry = kindBuild[kind]
    expect(matches(entry.onUseAfterOpen, `/repo/${id}`), id).toBe(true)
    const likely = 'likelyAfterOpen' in entry ? entry.likelyAfterOpen : []
    expect(matches(likely, `/repo/${id}`), id).toBe(false)
  }
  expect(
    matches(kindBuild.archive.onUseAfterOpen, '/repo/packages/viewer-archive/src/locales/de.ts'),
  ).toBe(false)
})

it('Docs runs as an island: its editor-wide state is one per tab', () => {
  // the opened .gladdoc Info, the font embedding host and Document properties are module
  // values of apps/docs: one per iframe, never shared between tabs (docs/spec/gladdoc.md, Info)
  expect(kindBuild.docs.mount).toBe('island')
  expect(pageEditors).not.toHaveProperty('docs')
})
