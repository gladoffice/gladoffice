// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/image-editor.md, The selection is part of the history: random batches of ops, undone
// and redone, give back the same layers, masks, pixels, selection and place.
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { pick, seeded, undoWalk } from '../../../tools/testing/undo-walk.mjs'
import { applyImageOps, type ApplyEnv } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { install } from '../src/layers/model'
import type { Layer } from '../src/pixels'
import { commitText } from '../src/text/commit'
import { boxes, solid, stubBrowser } from './harness'

afterEach(() => vi.restoreAllMocks())

const hash = (data: Uint8Array | Uint8ClampedArray) => createHash('sha1').update(data).digest('hex')
const box = { x: 5, y: 5, width: 30, height: 20 }
const line = [
  [5, 5],
  [40, 30],
]
const OPS = [
  { op: 'crop', ...box },
  { op: 'imageSize', width: 40 },
  { op: 'imageSize', width: 100, height: 50 },
  { op: 'canvasSize', width: 100, height: 90, fill: '#ffffff' },
  { op: 'flip', direction: 'horizontal' },
  { op: 'rotate', direction: 'left' },
  { op: 'rotate', angle: 12 },
  { op: 'selectRect', ...box },
  { op: 'selectEllipse', ...box },
  { op: 'selectNone' },
  { op: 'addLayer', fill: '#445566' },
  { op: 'addLayer', fill: '#aa5566' },
  { op: 'duplicateLayer' },
  { op: 'deleteLayer' },
  { op: 'renameLayer', name: 'New' },
  { op: 'moveLayer', by: 1 },
  { op: 'moveLayer', by: -1 },
  { op: 'groupLayer' },
  { op: 'ungroupLayer' },
  { op: 'mergeDown' },
  { op: 'setLayer', opacity: 40 },
  { op: 'setLayer', visible: false },
  { op: 'setLayer', blend: 'multiply' },
  { op: 'addMask' },
  { op: 'addMask' },
  { op: 'editMask', fill: 30 },
  { op: 'editMask', enabled: false },
  { op: 'deleteMask' },
  { op: 'deleteMask', apply: true },
  { op: 'move', dx: 7, dy: -3 },
  { op: 'move', dx: 70, dy: 0 }, // out of the canvas
  { op: 'transform', scaleX: 60, angle: 20 },
  { op: 'fill', color: '#ffcc00' },
  { op: 'brush', points: line, size: 6 },
  { op: 'eraser', points: line, size: 6 },
  { op: 'shapeLayer', shape: 'star', ...box },
  { op: 'editShape', fill: '#00ff00' },
  { op: 'text', text: 'Hi', x: 4, y: 4, size: 8 },
  { op: 'editText', text: 'Hey' },
  { op: 'layerStyle', stroke: { size: 2 } },
  { op: 'invertColors' },
  { op: 'brightnessContrast', brightness: 10, asLayer: true },
  { op: 'pixelArt', on: true },
  { op: 'setDocumentInfo', title: 'T' },
]
/** the ops that take no layer */
const WHOLE = /crop|Size|flip|rotate|select|addLayer|shapeLayer|^text|pixelArt|Info/

/** the picture as it is, its fields in one order */
function state(doc: PictureDoc): Record<string, string> {
  const layer = ({ pixels, mask, ...rest }: Layer): string =>
    JSON.stringify([
      ...Object.entries(rest)
        .filter(([, value]) => value !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
      [pixels.width, pixels.height, hash(pixels.data)],
      mask && layer(mask),
    ])
  return {
    size: `${doc.width} × ${doc.height}`,
    layers: doc.layers.map(layer).join('\n'),
    place: `${doc.active} ${doc.target}`,
    selection: doc.selection ? hash(doc.selection) : 'none',
    settings: JSON.stringify([doc.info, doc.pixelArt]),
    shown: hash(doc.flatten().data),
  }
}

it('random batches of ops undo and redo to the same picture', async () => {
  stubBrowser()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return boxes(this) as never
  } as never)
  const env: ApplyEnv = {
    text: ((doc: PictureDoc, spec: never) => commitText({ doc } as never, spec)) as never,
  }
  const done = new Set<string>()
  for (let seed = 1; seed <= 12; seed++) {
    const picture = solid(80, 60, [0, 0, 0, 255])
    for (let i = 0; i < picture.data.length; i++) if (i % 4 < 3) picture.data[i] = (i * 7) % 251
    const doc = new PictureDoc(80, 60, picture)
    install(doc)
    const batch = async (random: () => number) => {
      const place = { active: doc.active, target: doc.target }
      const ops: (Record<string, unknown> & { op: string })[] = Array.from(
        { length: random() < 0.3 ? 2 : 1 },
        () => {
          const op = pick(random, OPS)
          return WHOLE.test(op.op) || random() < 0.4
            ? op
            : { ...op, layer: Math.floor(random() * doc.layers.length) }
        },
      )
      // on a shape layer of its own: the walk rarely has one active
      if (ops[0]!.op === 'editShape')
        ops.splice(
          0,
          1,
          { op: 'shapeLayer', shape: 'star', ...box },
          { op: 'editShape', fill: '#00ff00' },
        )
      // a selection alone is no step (tests/history-selection.test.ts)
      if (ops.some(({ op }) => op.startsWith('select'))) ops.push({ op: 'addLayer' })
      const result = await applyImageOps(doc, ops, env)
      // refused, or nothing to change: at most another layer is active, which no step holds
      if ('failure' in result || !result.changed) return void Object.assign(doc, place)
      for (const { op } of ops) done.add(op)
      return `walk ${seed}: ${JSON.stringify(ops)}`
    }
    await undoWalk(
      {
        state: () => state(doc),
        depth: () => doc.history.size,
        undo: () => doc.undo(),
        redo: () => doc.redo(),
        act: async (random) => {
          for (;;) {
            const name = await batch(random)
            if (name) return name
          }
        },
      },
      seeded(seed),
      25,
    )
  }
  // every op took part (a refused one, such as a mask to delete where none is, proves nothing)
  expect(OPS.map(({ op }) => op).filter((op) => !done.has(op))).toEqual([])
})
