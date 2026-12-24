// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { agentGateContract } from '../../../../packages/platform/tests/agent-gate-contract'
import { createBlankProject } from '../model/factories'
import { AgentBatchCommand } from '../store/agent-commands'
import { Editor } from '../store/editor.svelte'
import { createSvgAgentSurface } from './surface'

agentGateContract('SVG', () => {
  const editor = new Editor({ project: createBlankProject() })
  vi.stubGlobal('fetch', async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    return new Response(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="5"/></svg>',
    )
  })
  let shell = 0
  editor.document.edits = documentEdits({ onEdit: (rev) => (shell = rev), onDirty() {} })
  const surface = createSvgAgentSurface({ editor })
  return {
    surface,
    shell: () => shell,
    takeBack: () => editor.document.undo(),
    person(n) {
      const { project } = editor.document
      editor.document.execute(AgentBatchCommand(project, { ...project, name: `typed ${n}` }))
      return `/name: "typed ${n}"`
    },
    kept: () => editor.document.project.name === 'typed 1',
    slow: { name: 'svg_asset_insert', input: { asset: 'svg-bouncing-ball' } },
    content: () => JSON.stringify(editor.document.project),
    edit: (n) => ({
      name: 'svg_apply',
      input: { ops: [{ op: 'addRect', x: n, y: n, width: 20, height: 10 }] },
    }),
    fails: () => ({
      name: 'svg_apply',
      input: {
        ops: [
          { op: 'addRect', x: 1, y: 1, width: 20, height: 10 },
          { op: 'delete', ids: ['none'] },
        ],
      },
    }),
    read: { name: 'svg_read', input: {} },
    idle: {
      selection: () => editor.selection.select(editor.document.project.rootIds.slice(0, 1)),
      zoom: () => editor.viewport.zoomTo(2),
      playhead: () => editor.playback.seek(100),
      save: () => editor.document.markSaved(),
    },
    dispose: () => surface.dispose(),
  }
})
