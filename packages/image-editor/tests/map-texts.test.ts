// SPDX-License-Identifier: Apache-2.0
// A text's source through the actions that change the picture's size or turn it
// (docs/spec/image-editor.md, Rotate and flip the image).
import { describe, expect, it } from 'vitest'
import { PictureDoc } from '../src/doc'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { blank } from '../src/pixels'
import { rotateByAngle } from '../src/rotate/angle'
import { canvasSize } from '../src/size/canvas'
import { fitCanvas } from '../src/size/fit'
import { cropTurned, reframe } from '../src/size/reframe'
import { turnImage } from '../src/size/turn'
import type { Key } from '../src/i18n'
import type { TextSource } from '../src/text/commit'
import { solid } from './harness'

const [W, H] = [40, 30]
const SIZE = 10
const source: TextSource = {
  spec: {
    x: 6,
    y: 5,
    value: 'Hi',
    font: 'Noto Sans',
    size: SIZE,
    bold: false,
    italic: false,
    color: '#112233',
    box: { extra: { vertical: false }, css: '' },
  } as TextSource['spec'],
  box: [6, 6, 26, 16],
}

/** a picture with a text layer whose lettering was moved 2 px right since it was drawn */
function picture() {
  const doc = new PictureDoc(W, H, blank(W, H))
  const lettering = blank(W, H)
  for (let y = 6; y < 16; y++)
    for (let x = 8; x < 28; x++) lettering.data.set([17, 34, 51, 255], (y * W + x) * 4)
  doc.addLayer(lettering, 'Hi', 'text').text = source
  return doc
}
/** where a saved PSD puts the text's first baseline, and which way it runs */
function saved(doc: PictureDoc) {
  const { width, height } = doc
  const file = encodePsd(doc.layers, width, height, solid(width, height, [0, 0, 0, 0]))
  const { spec, transform: t = [1, 0, 0, 1, 0, 0] } = decodePsd(file).layers[1]!.text!
  const [x, y] = [spec.x, spec.y + 0.925 * spec.size]
  const round = (n: number) => Math.round(n * 100) / 100 + 0
  return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5], t[0], t[1], t[2], t[3]].map(round)
}
const [X, Y] = [8, 5 + 0.925 * SIZE]

describe('a text through a crop, a turn or a new canvas', () => {
  const half = Math.SQRT1_2
  const round = (n: number) => Math.round(n * 100) / 100
  it.each<[string, (doc: PictureDoc) => void, number[]]>([
    [
      'cropped through its lettering',
      (d) => reframe(d, [12, 4, 32, 24], 'crop', { deleteCropped: true }),
      [X - 12, Y - 4, 1, 0, 0, 1],
    ],
    [
      'cropped through, the rest kept outside the canvas',
      (d) => reframe(d, [12, 4, 32, 24], 'crop'),
      [X - 12, Y - 4, 1, 0, 0, 1],
    ],
    [
      'cropped away',
      (d) => reframe(d, [30, 20, 40, 30], 'crop', { deleteCropped: true }),
      [X - 30, Y - 20, 1, 0, 0, 1],
    ],
    [
      'cropped away, kept outside the canvas',
      (d) => reframe(d, [30, 20, 40, 30], 'crop'),
      [X - 30, Y - 20, 1, 0, 0, 1],
    ],
    ['on a smaller canvas', (d) => canvasSize(d, 20, 30, 2), [X - 20, Y, 1, 0, 0, 1]],
    ['on a canvas cut to it', fitCanvas, [X - 8, Y - 6, 1, 0, 0, 1]],
    ['turned right', (d) => turnImage(d, 'right'), [H - Y, X, 0, 1, -1, 0]],
    ['turned left', (d) => turnImage(d, 'left'), [Y, W - X, 0, -1, 1, 0]],
    ['turned by 180°', (d) => turnImage(d, 'half'), [W - X, H - Y, -1, 0, 0, -1]],
    ['flipped', (d) => turnImage(d, 'flipH'), [W - X, Y, -1, 0, 0, 1]],
    ['flipped upside down', (d) => turnImage(d, 'flipV'), [X, H - Y, 1, 0, 0, -1]],
    [
      'turned by 45° and cropped',
      (d) => cropTurned(d, [3, 2, 33, 27], 45, true),
      [
        round(W / 2 + (X - W / 2 - Y + H / 2) * half - 3),
        round(H / 2 + (X - W / 2 + Y - H / 2) * half - 2),
        0.71,
        0.71,
        -0.71,
        0.71,
      ],
    ],
    [
      'turned by 45°',
      (d) => rotateByAngle(d, 45, 'Rotate by angle' as Key),
      [
        round(25 + (X - W / 2 - Y + H / 2) * half),
        round(25 + (X - W / 2 + Y - H / 2) * half),
        0.71,
        0.71,
        -0.71,
        0.71,
      ],
    ],
  ])('%s stands in the saved PSD where the picture shows it', (_, act, expected) => {
    const doc = picture()
    const before = saved(doc)
    act(doc)
    const after = saved(doc)
    after.forEach((n, i) => expect(n).toBeCloseTo(expected[i]!, 1))
    expect(doc.history.steps).toHaveLength(2)
    doc.undo()
    expect(doc.layers[1]!.text).toBe(source)
    expect(saved(doc)).toEqual(before)
    doc.redo()
    expect(saved(doc)).toEqual(after)
  })
})
