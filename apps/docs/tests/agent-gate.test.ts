// SPDX-License-Identifier: Apache-2.0
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { appendStreamedNodes } from '../src/renderer/file-load'

const paragraph = (text: string) => ({ type: 'docParagraph', content: [{ type: 'text', text }] })

agentGateContract(
  'Docs',
  () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: { type: 'doc', content: ['Mine.', 'Theirs.', 'Last.'].map(paragraph) },
    })
    const adapter = createDocsAgentSurface({
      getEditor: () => editor,
      getSourceGeneration: () => 1,
      editable: () => true,
      getNumIds: () => ({ bullet: null, ordered: null }),
    })
    return {
      surface: adapter.surface,
      person(n) {
        const end = 1 + editor.state.doc.child(0).content.size
        editor.view.dispatch(closeHistory(editor.state.tr.insertText(`typed ${n}`, 1, end)))
        return `typed ${n}`
      },
      content: () => JSON.stringify(editor.getJSON()),
      edit: (n) => ({
        name: 'replace_blocks',
        input: { startBlockIndex: 1, endBlockIndex: 1, html: `<p>AI ${n}</p>` },
      }),
      read: { name: 'get_document_context', input: {} },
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
          appendStreamedNodes(editor, [paragraph('Tail.')]),
      },
      dispose() {
        adapter.dispose()
        editor.destroy()
      },
    }
  },
  { names: true },
)
