// SPDX-License-Identifier: Apache-2.0
import { agentGateContract } from '../../platform/tests/agent-gate-contract'
import { createPictureAgentSurface } from '../src/agent/surface'
import { PictureDoc } from '../src/doc'
import { solid } from './harness'

agentGateContract(
  'Image',
  () => {
    const doc = new PictureDoc(8, 6, solid(8, 6, [0, 0, 255, 255]))
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => {},
      undo: () => doc.undo(),
    })
    return {
      surface,
      person(n) {
        doc.edit('stepFill', (pixels) => pixels.data.fill(n % 256, 0, 4))
        return `${n}`
      },
      content: () => [doc.layers.length, [...doc.layers[0]!.pixels.data.slice(0, 4)]],
      edit: (n) => ({
        name: 'image_apply',
        input: { ops: [{ op: 'renameLayer', layer: 0, name: `AI ${n}` }] },
      }),
      read: { name: 'image_read', input: {} },
      idle: { 'the active layer': () => void (doc.active = 0) },
      dispose: () => surface.dispose(),
    }
  },
  { names: false },
)
