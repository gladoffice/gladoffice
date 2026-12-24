// SPDX-License-Identifier: Apache-2.0
import { expect, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { AgentWriterPort, EditorContext, OfficeFile } from '@gladoffice/platform'
import type { NobodysChange } from '@gladoffice/platform/document-edits'
import { notifySubEditorState } from '@gladoffice/docs-core/editor/active-editor'
import { NOBODYS } from '@gladoffice/docs-core/editor/streaming-tail-guard'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import { closeHistory } from '@tiptap/pm/history'
import { addColumnAfter, addRowAfter } from '@tiptap/pm/tables'
import { TextSelection } from '@tiptap/pm/state'
import { blockNumber } from '@gladoffice/docs-core/ai/block-numbers'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { DOCUMENT_SETTINGS } from '../src/renderer/document-save-snapshot'
import { appendStreamedNodes } from '../src/renderer/file-load'
import { insertTableAt } from '../src/renderer/insert-actions'
import { mountEditor } from '../src/web/mount'
import './helpers/lazy-parts'

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
// jsdom decodes no picture
vi.stubGlobal(
  'Image',
  class {
    onload = () => {}
    naturalWidth = 1
    naturalHeight = 1
    set src(_: string) {
      queueMicrotask(() => this.onload())
    }
  },
)

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)
vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }))
vi.stubGlobal('CSS', { escape: (value: string) => value })
Object.defineProperty(document, 'fonts', {
  value: Object.assign(new EventTarget(), {
    status: 'loaded',
    ready: Promise.resolve(),
    add() {},
    check: () => true,
    load: async () => [],
  }),
})
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
Element.prototype.scrollTo ??= () => {}
Element.prototype.scrollIntoView ??= () => {}

const mounted = vi.hoisted(() => ({ controller: undefined as DocumentController | undefined }))
vi.mock('../src/renderer/document-controller.svelte', async (original) => {
  const actual = await original<typeof import('../src/renderer/document-controller.svelte')>()
  type Options = Parameters<typeof actual.createDocumentController>[0]
  return {
    ...actual,
    createDocumentController: (options: Options) =>
      (mounted.controller = actual.createDocumentController(options)),
  }
})

/** what each setting without a value becomes; one with a value is made anew, or turned round */
const SETTING: Partial<Record<(typeof DOCUMENT_SETTINGS)[number], unknown>> = {
  trailingStartType: 'oddPage',
  pageColor: 'FFEE00',
  header: { text: 'Top' },
  footer: { text: 'Foot' },
  pgNumEdit: { start: 3 },
  defaultFonts: { ascii: 'Carlito' },
  watermark: 'Draft',
  watermarkStyle: { diagonal: false },
  watermarkPicture: {
    image: { base64: PIXEL.split(',')[1], mime: 'image/png', widthPx: 1, heightPx: 1 },
  },
  themeFonts: { major: 'Carlito', minor: 'Carlito' },
  themeColors: { accent1: '112233' },
  protection: { edit: 'readOnly', enforced: false },
  writeProtection: { recommended: true },
  fontEmbedding: 'subset',
  docInfo: { title: 'Named' },
}

// a writer whose text shows in the document, one tick after another, before it lands
const agentWriter: AgentWriterPort = {
  write(_request, onUpdate) {
    const texts = ['<p>Draft</p>', '<p>Draft one</p><p>two</p>']
    texts.forEach((html, at) =>
      setTimeout(onUpdate, at * 350, { status: 'writing', writeId: 1, html, blocks: at + 1 }),
    )
    const result = new Promise<{ ok: true; html: string }>((resolve) =>
      setTimeout(resolve, 800, { ok: true, html: texts[1]! }),
    )
    return { result, stop() {}, decide: async () => false }
  },
}

agentGateContract('Docs', async () => {
  let rev = 0
  const target = document.body.appendChild(document.createElement('div'))
  const file: OfficeFile = {
    id: 'f1',
    name: 'Source.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    lastModified: 0,
    bytes: await buildBlankDocx(),
  }
  const handle = await mountEditor(target, {
    file,
    lang: 'en',
    agentSessionId: 'gate',
    agentHost: {
      async readAttachment() {
        await new Promise((resolve) => setTimeout(resolve, 15))
        const bytes = Uint8Array.from(atob(PIXEL.split(',')[1]!), (char) => char.charCodeAt(0))
        return { ok: true, value: { name: 'a1.png', bytes } }
      },
    },
    agentWriter,
    onEdit: (next: number) => (rev = next),
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
    platform: {
      files: { recent: async () => [] },
      settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    },
  } as unknown as EditorContext)
  await vi.waitFor(() => handle.save({ background: true }), { timeout: 15_000 })
  const controller = mounted.controller!
  const { editor } = controller
  editor.commands.insertContent(['One', 'Two', 'Three'].map((text) => `<p>${text}</p>`).join(''))
  insertTableAt(editor, 2, 2)
  flushSync()
  const surface = handle.agent!
  const dispatch = (tr: typeof editor.state.tr) => editor.view.dispatch(closeHistory(tr))
  /** the number of the block that `type` begins, with the caret in it */
  const at = (type: string) => {
    let index = -1
    editor.state.doc.forEach((node, offset, i) => {
      if (index >= 0 || node.type.name !== type) return
      index = i
      const caret = TextSelection.near(editor.state.doc.resolve(offset + 1))
      editor.view.dispatch(editor.state.tr.setSelection(caret))
    })
    return index
  }
  /** a block's name for the AI, which no edit shifts (docs-shared-agent.md, Block numbers) */
  const number = (index: number) => blockNumber(editor.state.doc, index)
  let n = 0
  const late = (change: NobodysChange) => () => {
    const { doc, tr } = editor.state
    const { attrs } = doc.child(0)
    tr.setNodeMarkup(0, undefined, { ...attrs, spaceAfter: (attrs.spaceAfter ?? 0) + 1 })
    editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta(NOBODYS, change))
  }
  const settings = DOCUMENT_SETTINGS.map((name): [string, () => string] => [
    `the setting ${name}`,
    () => {
      const context = controller.fileCtxRef.current as unknown as Record<string, unknown>
      const now = context[name] ?? null
      const next =
        typeof now === 'boolean' ? !now : name in SETTING && now !== null ? null : SETTING[name]
      const set = context[`set${name[0]!.toUpperCase()}${name.slice(1)}`]
      ;(set as (value: unknown) => void)(next === undefined ? structuredClone(now) : next)
      controller.fileCtxRef.current.dirtyRef.current = true
      return name
    },
  ])
  return {
    surface,
    shell() {
      flushSync()
      return rev
    },
    takeBack: () => editor.commands.undo(),
    late: {
      'page numbers after layout': late('page numbers after layout'),
      '3D poster': late('3D poster'),
      'live draft': late('live draft'),
    },
    person(n) {
      const end = 1 + editor.state.doc.child(0).content.size
      dispatch(editor.state.tr.insertText(`typed ${n}`, 1, end))
      return `typed ${n}`
    },
    kept: () => editor.state.doc.textContent.includes('typed 1'),
    others: {
      'an empty table row': () => {
        const table = at('docTable')
        addRowAfter(editor.state, dispatch)
        return `+ block ${number(table)}: <table`
      },
      'an empty table column': () => {
        const table = at('docTable')
        addColumnAfter(editor.state, dispatch)
        return `+ block ${number(table)}: <table`
      },
      'an empty paragraph': () => {
        const { doc, tr, schema } = editor.state
        dispatch(tr.insert(doc.content.size, schema.nodes.docParagraph!.create()))
        return `+ block ${number(doc.childCount)}: `
      },
      'a page break': () => {
        const { doc, tr } = editor.state
        const attrs = {
          ...doc.child(0).attrs,
          pageBreakBefore: !doc.child(0).attrs.pageBreakBefore,
        }
        dispatch(tr.setNodeMarkup(0, undefined, attrs))
        return `+ block ${number(0)}: `
      },
      'a paragraph taken out': () => {
        const { doc, tr } = editor.state
        const last = number(doc.childCount - 1)
        dispatch(tr.delete(doc.content.size - doc.lastChild!.nodeSize, doc.content.size))
        return `- block ${last}:`
      },
      ...Object.fromEntries(settings),
      'the page colour, with its value': () => {
        const { agentStores: stores } = controller
        stores.install({ ...stores.capture(), pageColor: `00FF0${++n % 10}` })
        return '/stores/pageColor: '
      },
      'a header being typed': () => {
        notifySubEditorState(true)
        return 'a header, footer or text box'
      },
    },
    content: () => JSON.stringify(editor.getJSON()),
    edit: (n) => ({
      name: 'replace_blocks',
      input: { startBlockIndex: 1, endBlockIndex: 1, html: `<p>AI ${n}</p>` },
    }),
    slow: { name: 'insert_picture', input: { url: 'attachment:a1', afterBlockIndex: 0 } },
    steps: {
      'the paper': [
        () => ({
          name: 'set_page_setup',
          input: { orientation: ++n % 2 ? 'landscape' : 'portrait' },
        }),
      ],
      'a watermark': [() => ({ name: 'set_watermark', input: { text: `Draft ${++n}` } })],
      'a break': [() => ({ name: 'insert_break', input: { blockIndex: 0, kind: 'page' } })],
    },
    effects: {
      'a draft that shows while it is written': {
        call: { name: 'write_document', input: { plan: 'Two lines', afterBlockIndex: 1 } },
        meanwhile: {
          async typing() {
            await vi.waitFor(() => expect(editor.state.doc.textContent).toContain('Draft'))
            const end = 1 + editor.state.doc.child(0).content.size
            dispatch(editor.state.tr.insertText('typed', 1, end))
            return 'typed'
          },
        },
      },
    },
    attachmentIds: ['a1'],
    read: { name: 'read_blocks', input: { startBlockIndex: 1, endBlockIndex: 1 } },
    idle: {
      selection: () => editor.commands.setTextSelection({ from: 1, to: 3 }),
      layout: late('page numbers after layout'),
      async save() {
        const saved = await handle.save()
        handle.saved!(saved, saved.rev)
        flushSync()
      },
      'the tail of a file that is still loading': () =>
        appendStreamedNodes(editor, [
          { type: 'docParagraph', content: [{ type: 'text', text: 'Tail.' }] },
        ]),
    },
    dispose() {
      flushSync(() => handle.dispose())
      target.remove()
    },
  }
})
