// SPDX-License-Identifier: Apache-2.0
import { newScore, scoreText } from '@gladoffice/music-core'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { createMusicAgentSurface } from '../src/agent/surface'
import { MusicController } from '../src/controller.svelte'

const ABC = 'X:1\nT:Imported\nM:4/4\nL:1/4\nK:C\nC D E F|\n'

agentGateContract('Music', () => {
  const controller = new MusicController(newScore('Song'))
  let shell = 0
  controller.edits = documentEdits({ onEdit: (rev) => (shell = rev), onDirty() {} })
  const player = { moveTo() {}, measure: () => Promise.reject(new Error('no sound here')) }
  const surface = createMusicAgentSurface(controller, player, undefined, async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    return { ok: true, value: { name: 'song.abc', bytes: new TextEncoder().encode(ABC) } }
  })
  return {
    surface,
    shell: () => shell,
    takeBack: () => controller.undo(),
    person(n) {
      controller.apply([{ op: 'setMeta', title: `Typed ${n}` }])
      return `Typed ${n}`
    },
    kept: () => controller.doc.meta.title === 'Typed 1',
    others: {
      // every bar after it has another number
      'a bar put in': () => {
        const section = controller.doc.sections[0]!.id
        controller.apply([{ op: 'addBar', section, at: 1 }])
        return 'bar '
      },
    },
    slow: { name: 'music_apply', input: { ops: [{ op: 'importScore', file: 'attachment:0' }] } },
    attachmentIds: ['a1'],
    content: () => scoreText(controller.doc),
    edit: (n) => ({
      name: 'music_apply',
      input: { ops: [{ op: 'setMeta', description: `AI ${n}` }] },
    }),
    fails: () => ({
      name: 'music_apply',
      input: {
        ops: [
          { op: 'setMeta', title: 'x' },
          { op: 'removePart', part: 'none' },
        ],
      },
    }),
    read: { name: 'music_read', input: {} },
    idle: {
      'the caret': () => controller.step(1),
      'a check': () => surface.inspect({}),
    },
    dispose: () => surface.dispose(),
  }
})
