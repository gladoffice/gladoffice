// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Command search in Docs (docs/spec/command-search.md): every command of the adapter can be
// shown where it lives (its tab, its menu, File › Export), showing one never runs it, and the
// ribbon index (src/web-svelte/command-search/ribbon-index.ts) lists every control the tabs
// draw with a command id.
import './helpers/lazy-parts'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { DEFAULT_SECTION } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { SearchCommand } from '@gladoffice/ui/command-search'
import Ribbon from '../src/web-svelte/Ribbon.svelte'
import type { RibbonProps } from '../src/renderer/ribbon-props'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { createDocumentCommands } from '../src/renderer/document-commands'
import { carries, source } from '../src/web-svelte/command-search'
import { ribbonProps } from './helpers/ribbon-props'
import { RIBBON_INDEX } from '../src/web-svelte/command-search/ribbon-index'

/** every command id of the ribbon index */
const INDEXED = new Set(
  Object.values(RIBBON_INDEX).flatMap((groups) =>
    groups.flatMap((group) => group.entries.map((entry) => entry.id)),
  ),
)

const cleanups: (() => void)[] = []
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Element.prototype.scrollIntoView ??= () => {}
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const paragraph = (text: string): JSONContent => ({
  type: 'docParagraph',
  content: [{ type: 'text', text }],
})
const table: JSONContent = {
  type: 'docTable',
  content: [0, 1].map((r) => ({
    type: 'docTableRow',
    content: [0, 1].map((c) => ({
      type: 'docTableCell',
      attrs: { colwidth: [100] },
      content: [paragraph(`${r}${c}`)],
    })),
  })),
}
const image: JSONContent = {
  type: 'docProtected',
  attrs: {
    blockType: 'image',
    docxIndex: 0,
    imageDataUrl: 'data:image/png;base64,b3JpZ2luYWw=',
    imageWidthPx: 200,
    imageHeightPx: 100,
    imageWrap: 'square-left',
  },
}

function editorWith(content: JSONContent[], select: (editor: Editor) => void) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: { type: 'doc', content },
  })
  select(editor)
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}

function mountDocs(editor: Editor, overrides: Partial<RibbonProps> = {}) {
  const ran: string[] = []
  const documentCommands = createDocumentCommands({
    hasDocument: () => true,
    print: () => void ran.push('print'),
    exportHtml: async () => void ran.push('export-html'),
    exportEpub: async () => void ran.push('export-epub'),
    preferences: () => void ran.push('preferences'),
    shortcuts: () => void ran.push('shortcuts'),
    zoom: () => void ran.push('zoom'),
    canIndent: () => true,
    hangingIndent: () => void ran.push('hanging-indent'),
  })
  const props: RibbonProps = createComponentProps({
    ...ribbonProps(editor, computeFormatState(editor)),
    lang: 'en',
    documentKey: {},
    active: true,
    section: { ...DEFAULT_SECTION },
    canComment: true,
    commentCount: 2,
    openCommentCount: 1,
    resolvedCommentCount: 1,
    commentAtCaret: true,
    revisionCount: 2,
    sources: [],
    documentCommands,
    pickImage: async () => null,
    windowCommands: { openNew: async () => void ran.push('new-tab') },
    onParagraphDialog: () => void ran.push('paragraph'),
    onPasteDefaults: () => void ran.push('paste-defaults'),
    ...overrides,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Ribbon, { target, props })
  flushSync()
  cleanups.push(() => {
    flushSync(() => void unmount(component))
    target.remove()
  })
  const search = source({
    root: () => target,
    lang: () => props.lang,
    ai: () => !!props.aiAvailable,
    documentCommands: () => documentCommands,
  })
  return { target, props, search, ran }
}

/** closes what a reveal opened: a menu (Escape), a ribbon dropdown (a press outside) */
async function closeAll(element: Element) {
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  flushSync()
  await tick()
}

async function located(view: ReturnType<typeof mountDocs>, commands: readonly SearchCommand[]) {
  const missing: string[] = []
  for (const command of commands) {
    if (command.place === 'shortcut' || command.place === 'context') continue
    const element = await view.search.reveal(command.id)
    if (!element?.isConnected || !carries(element, command.id)) missing.push(command.id)
    if (element) await closeAll(element)
  }
  return missing
}

/** Controls the tabs draw with a command id that the index leaves out on purpose. */
const UNLISTED = new Set([
  // the Font Color split button's caret: the face is listed
  'home.color',
  // the table Borders split button's caret: its face is listed
  'table.tableBorders',
  // More styles shows only when the gallery overflows; the Styles group is listed
  'home.more-styles',
  // the Paste split button's caret, named Paste too: its rows are listed under Paste
  'home.paste-menu',
])

/** Every command id drawn in the ribbon body of the shown tab, no menu open. */
function drawnIds(target: Element): string[] {
  const body = target.querySelector('[data-ribbon-body]')!
  return [...body.querySelectorAll<HTMLElement>('[data-command]')]
    .filter((element) => !element.closest('[data-rb-panel], .gs-dd-pop'))
    .map((element) =>
      element.dataset.value === undefined || element.matches('.gs-dd-btn')
        ? element.dataset.command!
        : `${element.dataset.command}=${element.dataset.value}`,
    )
}

/** a text box with text selected: the Shape Format tab and its Text group show */
const shapeSelected = (() => {
  const editor = new Editor({ extensions: editorExtensions, content: paragraph('x') })
  const state = { ...computeFormatState(editor), textboxSelected: true, shapeHasText: true }
  editor.destroy()
  return state
})()

async function everyTab(view: ReturnType<typeof mountDocs>, ids: Set<string>) {
  const unlisted: string[] = []
  for (const tab of view.target.querySelectorAll<HTMLButtonElement>('[data-ribbon-tab]')) {
    if (tab.getAttribute('aria-selected') !== 'true') tab.click()
    await vi.waitFor(() => expect(view.target.querySelector('[aria-busy="true"]')).toBeNull())
    flushSync()
    for (const id of drawnIds(view.target))
      if (!ids.has(id) && !UNLISTED.has(id)) unlisted.push(`${tab.dataset.ribbonTab}: ${id}`)
  }
  return unlisted
}

const aliasKeys = (): string[] =>
  [
    ...readFileSync(
      resolve(__dirname, '../../../packages/ui/src/command-search/aliases/docs/en.ts'),
      'utf8',
    ).matchAll(/^\s+'([^']+)':/gm),
  ].map((match) => match[1]!)

describe('command search in Docs', () => {
  it('docs: every searchable command can be located in the UI', async () => {
    const scenes: [string, () => Editor, Partial<RibbonProps>][] = [
      [
        'text',
        () => editorWith([paragraph('Ribbon target')], (e) => e.commands.setTextSelection(3)),
        // with an AI provider, so its controls are located too
        { aiAvailable: true },
      ],
      [
        'table',
        () => editorWith([table, paragraph('Gap')], (e) => e.commands.setTextSelection(4)),
        {},
      ],
      [
        'picture',
        () => editorWith([image, paragraph('After')], (e) => e.commands.setNodeSelection(0)),
        {},
      ],
      [
        'shape',
        () => editorWith([paragraph('Body')], (e) => e.commands.setTextSelection(1)),
        { formatState: shapeSelected },
      ],
      [
        'header',
        () => editorWith([paragraph('Body')], (e) => e.commands.selectAll()),
        {
          hfEditing: {
            kind: 'header',
            section: 0,
            sectionCount: 1,
            variant: 'default',
            linked: false,
            headerDistTwips: 720,
            footerDistTwips: 720,
            titlePg: false,
            evenOddHf: false,
          },
        },
      ],
    ]
    const all = new Set<string>()
    for (const [scene, editor, overrides] of scenes) {
      const view = mountDocs(editor(), overrides)
      const commands = await view.search.commands()
      const ids = commands.map((command) => command.id)
      expect(new Set(ids).size, scene).toBe(ids.length)
      for (const command of commands) {
        expect(command.id, scene).toBeTruthy()
        expect(command.name, `${scene} ${command.id}`).toBeTruthy()
        if (command.place === 'shortcut') expect(command.shortcut, command.id).toBeTruthy()
        else expect(command.path.length, `${scene} ${command.id}`).toBeGreaterThan(0)
      }
      // each scene shows what the earlier ones could not (its contextual tab): a menu its
      // selection disables (Drop Cap with a picture selected) is shown in the text scene
      const fresh = commands.filter((command) => !all.has(command.id))
      ids.forEach((id) => all.add(id))
      expect(await located(view, fresh), scene).toEqual([])
      expect(await everyTab(view, INDEXED), scene).toEqual([])
      // nothing ran
      expect(view.ran, scene).toEqual([])
      for (const cleanup of cleanups.splice(0).reverse()) cleanup()
    }
    // the contextual tabs were there in their scenes
    for (const id of ['table-layout.ribbonMergeCells', 'picture.ribbonCrop', 'hf.close'])
      expect(all).toContain(id)
    for (const key of aliasKeys()) expect(all, key).toContain(key)
  }, 600_000)

  it('names, paths and keys come from the ribbon in the interface language', async () => {
    const view = mountDocs(editorWith([paragraph('x')], (e) => e.commands.selectAll()))
    const byId = new Map((await view.search.commands()).map((command) => [command.id, command]))
    expect(byId.get('home.bold')).toMatchObject({ name: 'Bold', path: ['Home', 'Font'] })
    expect(byId.get('home.bold')!.shortcut).toBeTruthy()
    expect(byId.get('home.cut')!.name).toBe('Cut')
    expect(byId.get('layout.orient=landscape')!.path).toEqual([
      'Layout',
      'Page Setup',
      'Orientation',
    ])
    expect(byId.get('file.export-html')!.path[1]).toBe('Export')
    expect(byId.get('shortcut.style-h1')).toMatchObject({ place: 'shortcut', path: [] })
    // a key shown on a control is not listed again on its own
    expect(byId.has('shortcut.bold')).toBe(false)
    expect(byId.has('shortcut.command-search')).toBe(false)
    // contextual tabs only while they are shown, AI only with a provider
    expect(byId.has('table-layout.ribbonMergeCells')).toBe(false)
    expect(byId.has('home.ai-open')).toBe(false)
  })

  it('a collapsed ribbon expands and a tab not loaded yet opens to show a command', async () => {
    const view = mountDocs(editorWith([paragraph('x')], (e) => e.commands.selectAll()))
    const home = view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="home"]')!
    home.click()
    flushSync()
    expect(view.target.querySelector('.ribbon-collapsed')).not.toBeNull()
    await view.search.commands()
    const element = await view.search.reveal('review.accept-all')
    expect(view.target.querySelector('.ribbon-collapsed')).toBeNull()
    expect(element && carries(element, 'review.accept-all')).toBe(true)
    expect(view.ran).toEqual([])
  })

  it("Docs' own keys leave Alt+Q and Control-Command-U to the search", async () => {
    // quick access takes the key on window capture (QuickAccess.svelte); the document
    // commands Docs dispatches from its own handler never claim it
    const view = mountDocs(editorWith([paragraph('x')], (e) => e.commands.selectAll()))
    const registry = createDocumentCommands({
      hasDocument: () => true,
      print: () => void view.ran.push('print'),
      exportHtml: async () => void view.ran.push('export-html'),
      preferences: () => void view.ran.push('preferences'),
      shortcuts: () => void view.ran.push('shortcuts'),
      zoom: () => void view.ran.push('zoom'),
      canIndent: () => true,
      hangingIndent: () => void view.ran.push('hanging-indent'),
    })
    for (const init of [
      { code: 'KeyQ', key: 'q', altKey: true },
      { code: 'KeyU', key: 'u', ctrlKey: true, metaKey: true },
    ]) {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      expect(await registry.dispatchShortcut(event, { inEditor: true }), init.code).toBe(false)
      view.target.querySelector('[data-command="home.bold"]')!.dispatchEvent(event)
      expect(event.defaultPrevented, init.code).toBe(false)
    }
    expect(view.ran).toEqual([])
  })

  it('docs: the commands Run can activate', async () => {
    const view = mountDocs(editorWith([paragraph('x')], (e) => e.commands.setTextSelection(1)))
    const commands = await view.search.commands()
    const direct = commands.filter((command) => command.direct).map((command) => command.id)
    if (process.env.DUMP_DIRECT)
      (await import('node:fs')).writeFileSync(
        process.env.DUMP_DIRECT,
        JSON.stringify(direct.sort()),
      )
    expect(direct.sort()).toEqual([...DIRECT].sort())
    for (const id of direct) {
      // read afresh, as each search does: a control drawn before may be on another tab now
      await view.search.commands()
      const element = await view.search.reveal(id)
      expect(
        element?.matches('button, [role^="menuitem"], [role="option"], a, input[type="checkbox"]'),
        id,
      ).toBe(true)
      await closeAll(element!)
    }
    expect(view.ran).toEqual([])
  }, 600_000)
})

/**
 * Run clicks these controls (docs/spec/command-search.md, Run) with plain text selected: the
 * regular tabs' commands and File › Export, not the menus, pickers and fields, nor the commands
 * that delete without asking (ribbon-index.ts, PICKERS and DESTRUCTIVE).
 */
const DIRECT: readonly string[] = [
  'design.import-design-md',
  'design.pgborders',
  'design.pgborders=box',
  'design.pgborders=none',
  'design.theme',
  'design.themecolors',
  'design.themefonts',
  'design.watermark',
  'design.watermark-custom',
  'draw.eraser',
  'draw.highlighter',
  'draw.pen',
  'draw.select',
  'file.export-epub',
  'file.export-html',
  'file.export-html-folder',
  'home.align-center',
  'home.align-justify',
  'home.align-left',
  'home.align-right',
  'home.bold',
  'home.border=b',
  'home.border=l',
  'home.border=none',
  'home.border=r',
  'home.border=t',
  'home.border=tblr',
  'home.borders',
  'home.bullets',
  'home.bullets-menu',
  'home.case=lower',
  'home.case=sentence',
  'home.case=title',
  'home.case=toggle',
  'home.case=upper',
  'home.change-case',
  'home.copy',
  'home.cut',
  'home.define-list=bullet',
  'home.define-list=multi',
  'home.define-list=number',
  'home.find',
  'home.font-color',
  'home.format-painter',
  'home.grow-font',
  'home.indent-decrease',
  'home.indent-increase',
  'home.italic',
  'home.line-spacing-options',
  'home.multilevel',
  'home.numbering',
  'home.numbering-menu',
  'home.paste',
  'home.paste-merge',
  'home.paste-source',
  'home.paste-special',
  'home.paste-text',
  'home.replace',
  'home.select-all',
  'home.set-default-paste',
  'home.set-numbering-value',
  'home.show-marks',
  'home.shrink-font',
  'home.spaceAfter',
  'home.spaceBefore',
  'home.spacing',
  'home.strike',
  'home.styles-pane',
  'home.subscript',
  'home.superscript',
  'home.text-highlight-color',
  'home.underline',
  'insert.BlankPage',
  'insert.Bookmark',
  'insert.Chart',
  'insert.CrossRef',
  'insert.Link',
  'insert.PageBreak',
  'insert.Picture',
  'insert.comment',
  'insert.cover',
  'insert.dropCap',
  'insert.dropCap=drop',
  'insert.dropCap=margin',
  'insert.equation',
  'insert.field',
  'insert.field=DATE',
  'insert.field=FILENAME',
  'insert.field=NUMPAGES',
  'insert.field=PAGE',
  'insert.field=TIME',
  'insert.footer',
  'insert.header',
  'insert.header-footer-edit=footer',
  'insert.header-footer-edit=header',
  'insert.page-number-format',
  'insert.pagenum',
  'insert.pagenum=ribbonPnBottomCenter',
  'insert.pagenum=ribbonPnBottomLeft',
  'insert.pagenum=ribbonPnBottomRight',
  'insert.pagenum=ribbonPnTopCenter',
  'insert.pagenum=ribbonPnTopLeft',
  'insert.pagenum=ribbonPnTopRight',
  'insert.shape',
  'insert.svgAssets',
  'insert.symbol',
  'insert.table',
  'insert.table-dialog',
  'insert.text-box-simple',
  'insert.textBox',
  'insert.textBox=draw',
  'insert.wordArt',
  'layout.arrange-pos',
  'layout.arrange-wrap',
  'layout.columns',
  'layout.columns=1',
  'layout.columns=2',
  'layout.columns=3',
  'layout.margins',
  'layout.margins-custom',
  'layout.margins=mirrored',
  'layout.margins=moderate',
  'layout.margins=narrow',
  'layout.margins=normal',
  'layout.margins=office2003',
  'layout.margins=wide',
  'layout.orient',
  'layout.orient=landscape',
  'layout.orient=portrait',
  'layout.paper',
  'layout.paper-more',
  'layout.sectbreak',
  'layout.sectbreak=ribbonBreakColumn',
  'layout.sectbreak=ribbonBreakPage',
  'layout.sectbreak=ribbonBreakTextWrapping',
  'layout.section-break=continuous',
  'layout.section-break=evenPage',
  'layout.section-break=nextPage',
  'layout.section-break=oddPage',
  'references.Bibliography',
  'references.Caption',
  'references.Citation',
  'references.Endnote',
  'references.Footnote',
  'references.Index',
  'references.Toc',
  'references.TocUpdate',
  'references.add-source',
  'references.insert-index',
  'references.mark-entry',
  'review.accept-all',
  'review.accept-one',
  'review.acceptRev',
  'review.deleteComment',
  'review.rejectRev',
  'review.revDisplay',
  'review.ribbonCompare',
  'review.ribbonNewComment',
  'review.ribbonNextChange',
  'review.ribbonNextComment',
  'review.ribbonPrevChange',
  'review.ribbonPrevComment',
  'review.ribbonProtectDoc',
  'review.ribbonRevDisplay=all',
  'review.ribbonRevDisplay=none',
  'review.ribbonRevDisplay=original',
  'review.ribbonRevDisplay=simple',
  'review.ribbonShowComments',
  'review.ribbonSpellcheckBtn',
  'review.ribbonTrackChanges',
  'view.ribbonDarkMode',
  'view.ribbonGridlines',
  'view.ribbonNavPane',
  'view.ribbonNewTab',
  'view.ribbonOutlineView',
  'view.ribbonPagePreview',
  'view.ribbonPageWidth',
  'view.ribbonPrintLayout',
  'view.ribbonReadMode',
  'view.ribbonRuler',
  'view.ribbonSplit',
  'view.ribbonWebLayout',
  'view.ribbonWholePage',
  'view.ribbonZoom100',
  'view.ribbonZoomDialog',
  'view.ribbonZoomIn',
  'view.ribbonZoomOut',
]
