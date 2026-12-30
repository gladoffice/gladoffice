// SPDX-License-Identifier: Apache-2.0
import { readDocument } from '@gladoffice/subtitles-core/document'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { createSubtitleAgentSurface } from '../src/agent/surface'
import { SubtitleController } from '../src/controller.svelte'
import { srt } from './harness'

agentGateContract('Subtitles', () => {
  const controller = new SubtitleController(readDocument(srt(3), 'srt'), () => {})
  let shell = 0
  controller.edits = documentEdits({ onEdit: (rev) => (shell = rev), onDirty() {} })
  const surface = createSubtitleAgentSurface(controller)
  let n = 0
  return {
    surface,
    shell: () => shell,
    takeBack: () => controller.undo(),
    person(n) {
      controller.setText(1, `Typed ${n}`)
      return `Typed ${n}`
    },
    kept: () => controller.doc.cues[0]!.text === 'Typed 1',
    others: {
      'a time': () => {
        controller.setTimes(2, { end: 2500 + ++n })
        return String(2500 + n)
      },
    },
    content: () => JSON.stringify(controller.doc.cues),
    edit: (n) => ({
      name: 'subtitles_apply',
      input: { ops: [{ op: 'setCue', id: 3, text: `AI ${n}` }] },
    }),
    fails: () => ({
      name: 'subtitles_apply',
      input: {
        ops: [
          { op: 'setCue', id: 3, text: 'x' },
          { op: 'setCue', id: 99, text: 'y' },
        ],
      },
    }),
    read: { name: 'subtitles_read', input: {} },
    idle: {
      selection: () => controller.select(2),
      'select all': () => controller.selectAll(),
      message: () => controller.say('a note'),
    },
    dispose: () => surface.dispose(),
  }
})
