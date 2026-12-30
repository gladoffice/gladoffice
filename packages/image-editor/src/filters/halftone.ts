// SPDX-License-Identifier: Apache-2.0
// Filter › Halftone (docs/spec/image-editor.md, More adjustments and filters → Light and style
// effects): the picture as printed dots, larger where it is darker: four inks, each on a screen
// at its own angle, or black alone.
import { luma } from '../adjust/maths'
import { gaussian, within } from './blur'
import { defineFilter } from './def'

/** the screens' angles from black's, as printers set them so the dots do not beat against each other */
const SCREENS = [
  { ink: 0, turn: -30 },
  { ink: 1, turn: 30 },
  { ink: 2, turn: -45 },
  { ink: 3, turn: 0 },
] as const

/** a screen's height (0–1) at (u, v) in cells: highest in the middle of a dot, so dots grow, join and leave holes */
const height = (u: number, v: number) =>
  0.5 + (Math.cos(2 * Math.PI * u) + Math.cos(2 * Math.PI * v)) / 4

/** for a cover of k / 255, the height above which there is ink: the screen's own share of heights */
const LEVEL = (() => {
  const n = 128
  const all = new Float32Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) all[y * n + x] = height(x / n, y / n)
  all.sort()
  return Float32Array.from({ length: 256 }, (_, k) =>
    k === 0 ? 2 : k === 255 ? -1 : all[Math.round((1 - k / 255) * (all.length - 1))]!,
  )
})()

export default defineFilter({
  name: 'halftone',
  defaults: () => ({ cellSize: 8, angle: 45, inks: 'colorInks' }),
  fields: [
    { key: 'cellSize', kind: 'range', min: 3, max: 100, px: true },
    { key: 'angle', kind: 'range', min: -90, max: 90, unit: '°' },
    { key: 'inks', kind: 'choice', options: ['colorInks', 'blackAndWhite'] },
  ],
  framed: () => true,
  render: (values) => (src, dst, progress) => {
    const cell = within(values.cellSize, 1, 100)
    const angle = within(values.angle, -90, 90)
    const screens = values.inks === 'blackAndWhite' ? SCREENS.slice(3) : SCREENS
    const { width, height: rows } = src
    // details much finer than the screen would tear the dots
    gaussian(src, dst, cell / 5, progress && ((share) => progress(share / 2)))
    const d = dst.data
    const turned = screens.map(({ ink, turn }) => {
      const a = ((angle + turn) * Math.PI) / 180
      return { ink, x: Math.cos(a) / cell, y: Math.sin(a) / cell }
    })
    // the height changes by at most π / 2 a cell: the dots' edges are a pixel wide
    const soft = cell / 1.6
    // a reduced preview's cells of under 3 px cannot show dots: they fade to the even tone
    const dots = within(cell - 2, 0, 1)
    const cover = [0, 0, 0, 0]
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        if (screens.length === 1) cover[3] = 255 - luma(d[i]!, d[i + 1]!, d[i + 2]!)
        else {
          const most = Math.max(d[i]!, d[i + 1]!, d[i + 2]!)
          // black ink for the dark part that all three share; the colours carry the light part
          const black = Math.max(0, 1 - most / 170)
          for (let c = 0; c < 3; c++) cover[c] = 255 - Math.min(255, d[i + c]! / (1 - black * 0.98))
          cover[3] = black * 255
        }
        const paper = [255, 255, 255]
        for (const { ink, x: ux, y: uy } of turned) {
          const at = height(x * ux + y * uy, y * ux - x * uy)
          const dot = within((at - LEVEL[Math.round(cover[ink]!)]!) * soft + 0.5, 0, 1)
          const inked = dot * dots + (cover[ink]! / 255) * (1 - dots)
          if (ink < 3) paper[ink]! *= 1 - inked
          else for (let c = 0; c < 3; c++) paper[c]! *= 1 - inked * 0.92
        }
        d[i] = paper[0]!
        d[i + 1] = paper[1]!
        d[i + 2] = paper[2]!
        d[i + 3] = src.data[i + 3]!
      }
      if (progress && (y & 63) === 63) progress(0.5 + y / rows / 2)
    }
  },
})
