// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import type { AgentSurface, EditorContext } from '@gladoffice/platform'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { mountEditor } from '../src/index'

// jsdom has no layout; CodeMirror measures selected ranges after a selection change.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

agentGateContract('Code & Text', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  let shell = 0
  const handle = await mountEditor(host, {
    file: {
      id: 'f1',
      name: 'a.txt',
      bytes: new TextEncoder().encode('one\ntwo\nthree\n'),
      mimeType: 'text/plain',
      lastModified: 1,
    },
    lang: 'en',
    platform: {} as EditorContext['platform'],
    agentSessionId: 'gate',
    onEdit: (rev) => (shell = rev),
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  })
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  return {
    surface: handle.agent as AgentSurface,
    shell: () => shell,
    takeBack: () => undo(view),
    person(n) {
      view.dispatch({ changes: { from: 0, insert: `typed ${n}\n` }, userEvent: 'input.type' })
      return `typed ${n}`
    },
    kept: () => view.state.doc.toString().includes('typed 1\n'),
    others: {
      'an empty line': () => {
        const { length, lines } = view.state.doc
        view.dispatch({ changes: { from: length, insert: '\n' }, userEvent: 'input.type' })
        return `,${lines - Math.max(0, lines - 3)} +`
      },
    },
    content: () => view.state.doc.toString(),
    edit: (n) => ({
      name: 'text_apply',
      input: { ops: [{ op: 'insert', line: 1, text: `ai ${n}` }] },
    }),
    fails: () => ({
      name: 'text_apply',
      input: {
        ops: [
          { op: 'insert', line: 1, text: 'x' },
          { op: 'replace', find: 'none of this', with: 'x' },
        ],
      },
    }),
    read: { name: 'text_read', input: {} },
    idle: {
      selection: () => view.dispatch({ selection: { anchor: 2 } }),
      scrolling: () => view.dispatch({ effects: EditorView.scrollIntoView(0) }),
      save: () => handle.save(),
    },
    dispose() {
      handle.dispose()
      host.remove()
    },
  }
})
