// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { closeHistory } from '@tiptap/pm/history'
import { addColumnAfter, addRowAfter } from '@tiptap/pm/tables'
import { TextSelection } from '@tiptap/pm/state'
import { blockNumber } from '@gladoffice/docs-core/ai/block-numbers'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { currentDocGeneration } from '../src/renderer/file-actions'
import { appendStreamedNodes } from '../src/renderer/file-load'
import { insertTableAt } from '../src/renderer/insert-actions'
import { fixture } from './helpers/agent-controller-fixture'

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

agentGateContract('Docs', async () => {
  const { controller, stores, adapter: first } = await fixture()
  await first.surface.endRun({ runId: 'run' })
  first.dispose()
  const { editor } = controller
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  insertTableAt(editor, 2, 2)
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => currentDocGeneration(editor),
    editable: () => true,
    getNumIds: () => ({ bullet: null, ordered: null }),
    stores,
    resolveAttachment: async () => {
      await new Promise((resolve) => setTimeout(resolve, 15))
      return { dataUrl: PIXEL }
    },
  })
  const { surface } = adapter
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
  return {
    surface,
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
      'the page colour': () => {
        stores.install({ ...stores.capture(), pageColor: ++n % 2 ? 'FFEE00' : '00EEFF' })
        return '/stores/pageColor: '
      },
      Info: () => {
        controller.fileCtxRef.current.setDocInfo?.({ title: `Named ${++n}` } as never)
        return `"Named ${n}"`
      },
    },
    content: () => JSON.stringify(editor.getJSON()),
    edit: (n) => ({
      name: 'replace_blocks',
      input: { startBlockIndex: 1, endBlockIndex: 1, html: `<p>AI ${n}</p>` },
    }),
    slow: { name: 'insert_picture', input: { url: 'attachment:a1', afterBlockIndex: 0 } },
    attachmentIds: ['a1'],
    read: { name: 'read_blocks', input: { startBlockIndex: 1, endBlockIndex: 1 } },
    idle: {
      selection: () => editor.commands.setTextSelection({ from: 1, to: 3 }),
      // the page numbers of a contents table, a late picture: no step of anybody's
      layout: () =>
        editor.view.dispatch(
          editor.state.tr
            .setNodeMarkup(0, undefined, { ...editor.state.doc.child(0).attrs })
            .setMeta('addToHistory', false),
        ),
      'the tail of a file that is still loading': () =>
        appendStreamedNodes(editor, [
          { type: 'docParagraph', content: [{ type: 'text', text: 'Tail.' }] },
        ]),
    },
    dispose: () => adapter.dispose(),
  }
})
