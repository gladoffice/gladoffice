// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { AudioDoc } from '@gladoffice/audio-core'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { createAudioAgentSurface } from '../src/agent/surface'
import { AudioController } from '../src/controller.svelte'

agentGateContract(
  'Audio',
  () => {
    const sound = Float32Array.from({ length: 16_000 }, (_, i) => 0.5 * Math.sin(i / 10))
    const controller = new AudioController(
      AudioDoc.fromChannels([sound], 8000, 'Voice'),
      vi.fn(),
      vi.fn(),
      async () => null,
    )
    const surface = createAudioAgentSurface(controller)
    return {
      surface,
      async person(n) {
        await controller.apply([{ op: 'addLabel', at: 0.1, to: 0.2, text: `typed ${n}` }])
        return `typed ${n}`
      },
      content: () => JSON.stringify([controller.doc.tracks, controller.doc.labels]),
      edit: (n) => ({
        name: 'audio_apply',
        input: { ops: [{ op: 'addLabel', at: 1, to: 1.1, text: `ai ${n}` }] },
      }),
      read: { name: 'audio_read', input: {} },
      idle: {
        selection: () =>
          void (controller.selection = { ...controller.selection, start: 100, end: 900 }),
        zoom: () => void (controller.zoom = 3),
        scrolling: () => void (controller.scroll = 40),
        theme: () => void (controller.theme = 'dark'),
      },
      dispose: () => surface.dispose(),
    }
  },
  { names: false },
)
