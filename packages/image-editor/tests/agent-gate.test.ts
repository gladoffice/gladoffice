// SPDX-License-Identifier: Apache-2.0
import { agentGateContract } from '../../platform/tests/agent-gate-contract'
import { createPictureAgentSurface } from '../src/agent/surface'
import { PictureDoc } from '../src/doc'
import { pictureEdits } from '../src/edits'
import { solid } from './harness'

agentGateContract('Image', () => {
  const doc = new PictureDoc(8, 6, solid(8, 6, [0, 0, 255, 255]))
  let shell = 0
  const edits = pictureEdits(doc, { onEdit: (rev) => (shell = rev), onDirty() {} })
  doc.onChange = edits
  // as in the app, the person's edit waits while a batch of the AI runs
  let free = Promise.resolve()
  let release = () => {}
  const surface = createPictureAgentSurface({
    busy: async (on) => {
      if (on) free = new Promise((resolve) => (release = resolve))
      else release()
    },
    doc: () => doc,
    edits,
    colors: () => ({ foreground: '#000000', background: '#ffffff' }),
    readsPictures: () => false,
    selectionChanged: () => {},
    finishPending: () => {},
    undo: () => doc.undo(),
  })
  return {
    surface,
    shell: () => shell,
    takeBack: () => free.then(() => doc.undo()),
    async person(n) {
      await free
      doc.edit('stepFill', (pixels) => pixels.data.fill(n % 256, 0, 4))
      return `, layer "${doc.layer.name}"`
    },
    kept: () => doc.layers[0]!.pixels.data[0] === 1,
    others: {
      'a new layer': () => `, layer "${doc.addLayer(solid(8, 6, [0, 0, 0, 0]), 'Mine').name}"`,
      'the paper': () => {
        doc.setPaper(doc.paper === 'smooth' ? 'canvas' : 'smooth')
        return `, layer "${doc.layer.name}"`
      },
    },
    slow: { name: 'image_apply', input: { ops: [{ op: 'gaussianBlur', layer: 0, radius: 1 }] } },
    holds: true,
    content: () => [doc.layers.length, [...doc.layers[0]!.pixels.data.slice(0, 4)]],
    edit: (n) => ({
      name: 'image_apply',
      input: { ops: [{ op: 'renameLayer', layer: 0, name: `AI ${n}` }] },
    }),
    fails: () => ({
      name: 'image_apply',
      input: {
        ops: [
          { op: 'gaussianBlur', layer: 0, radius: 1 },
          { op: 'renameLayer', layer: 9, name: 'x' },
        ],
      },
    }),
    read: { name: 'image_read', input: {} },
    idle: { 'the active layer': () => void (doc.active = 0) },
    dispose: () => surface.dispose(),
  }
})
