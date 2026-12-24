// SPDX-License-Identifier: Apache-2.0
import { agentGateContract } from '../../../platform/tests/agent-gate-contract'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument } from '../types'
import { createDocument, createText } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'

for (const kind of [undefined, 'deck', 'site', 'video'] as ArtboardDocument['kind'][])
  agentGateContract(
    `Artboard, ${kind ?? 'design'}`,
    () => {
      const doc = createDocument({ name: 'Gate', width: 1920, height: 1080 })
      if (kind) doc.kind = kind
      const mine = createText({ text: 'Mine', width: 400, color: '#111111' })
      const ai = { ...createText({ text: 'AI', width: 400, color: '#111111' }), id: 'ai', y: 300 }
      doc.pages[0]!.elements = [mine, ai]
      editor.loadDoc(doc)
      const surface = createArtboardAgentSurface()
      return {
        surface,
        person(n) {
          editor.mapDocument((d) => {
            const first = d.pages[0]!.elements[0]!
            if (first.type === 'text') first.text = `typed ${n}`
          })
          return `typed ${n}`
        },
        content: () => JSON.stringify(editor.doc.pages),
        edit: (n) => ({
          name: 'design_apply',
          input: { ops: [{ op: 'setText', id: 'ai', text: `AI ${n}` }] },
        }),
        read: { name: 'design_read', input: {} },
        idle: {
          selection: () => editor.select(['ai']),
          zoom: () => editor.zoomTo(0.5),
          'a layout of its own': () => editor.mapDocument(() => {}, { noHistory: true }),
          save: () => void (editor.dirty = false),
        },
        dispose: () => surface.dispose(),
      }
    },
    { names: true },
  )
