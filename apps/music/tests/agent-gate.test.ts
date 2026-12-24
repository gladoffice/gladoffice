// SPDX-License-Identifier: Apache-2.0
import { newScore, scoreText } from '@gladoffice/music-core'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { createMusicAgentSurface } from '../src/agent/surface'
import { MusicController } from '../src/controller.svelte'

agentGateContract(
  'Music',
  () => {
    const controller = new MusicController(newScore('Song'))
    const surface = createMusicAgentSurface(controller)
    return {
      surface,
      person(n) {
        controller.apply([{ op: 'setMeta', title: `Typed ${n}` }])
        return `Typed ${n}`
      },
      content: () => scoreText(controller.doc),
      edit: (n) => ({
        name: 'music_apply',
        input: { ops: [{ op: 'setMeta', description: `AI ${n}` }] },
      }),
      read: { name: 'music_read', input: {} },
      idle: {
        'the caret': () => controller.step(1),
        'a check': () => surface.inspect({}),
      },
      dispose: () => surface.dispose(),
    }
  },
  { names: true },
)
