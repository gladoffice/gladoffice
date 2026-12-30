// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { AudioDoc, writeWav } from '@gladoffice/audio-core'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { createAudioAgentSurface } from '../src/agent/surface'
import { AudioController } from '../src/controller.svelte'

agentGateContract('Audio', () => {
  const sound = Float32Array.from({ length: 16_000 }, (_, i) => 0.5 * Math.sin(i / 10))
  const controller = new AudioController(
    AudioDoc.fromChannels([sound], 8000, 'Voice'),
    vi.fn(),
    vi.fn(),
    async () => null,
  )
  let shell = 0
  controller.edits = documentEdits({ onEdit: (rev) => (shell = rev), onDirty() {} })
  const surface = createAudioAgentSurface(controller, async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    return { ok: true, value: { name: 'take.wav', bytes: writeWav([sound], 8000) } }
  })
  let n = 0
  return {
    surface,
    shell: () => shell,
    takeBack: () => controller.undo(),
    async person(n) {
      await controller.apply([{ op: 'addLabel', at: 0.1, to: 0.2, text: `typed ${n}` }])
      return `typed ${n}`
    },
    kept: () => controller.doc.labels.some((label) => label.text === 'typed 1'),
    others: {
      'a volume': async () => {
        const track = controller.doc.tracks[0]!.id
        await controller.apply([{ op: 'setTrack', track, volume: ++n % 2 ? 0.5 : 0.75 }])
        return '/tracks/0'
      },
      // everything after it has another time
      'seconds cut out': async () => {
        const track = controller.doc.tracks[0]!.id
        await controller.apply([{ op: 'delete', track, from: 0.3, to: 0.31 }])
        return '/tracks/0'
      },
    },
    slow: {
      name: 'audio_apply',
      input: { ops: [{ op: 'addTrack', name: 'Take', file: 'attachment:0' }] },
    },
    attachmentIds: ['a1'],
    content: () => JSON.stringify([controller.doc.tracks, controller.doc.labels]),
    edit: (n) => ({
      name: 'audio_apply',
      input: { ops: [{ op: 'addLabel', at: 1, to: 1.1, text: `ai ${n}` }] },
    }),
    fails: () => ({
      name: 'audio_apply',
      input: {
        ops: [
          { op: 'addLabel', at: 1, to: 1.1, text: 'x' },
          { op: 'setTrack', track: 'none', volume: 1 },
        ],
      },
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
})
