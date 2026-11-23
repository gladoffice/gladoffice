// SPDX-License-Identifier: MIT
// Standing on the ground (docs/spec/svg-asset-library.md, 13): a standing figure gets a soft
// contact shadow, and a floor line where nothing is under its feet.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { addContacts, darker, withInserted } from '../tools/ground-contact'

const ID = 'people-walker-jacket-flat-cut'
const SVG = readFileSync(
  new URL(`../../../tools/svg-assets/tests/fixtures/${ID}.svg`, import.meta.url),
  'utf8',
)
const meta = new Map([
  [ID, { category: 'people', style: 'flat-cut' }],
  ['objects-cup', { category: 'objects', style: 'flat-cut', size: { class: 'cup' } }],
])
type KeyframeMotion = { effect: 'keyframes'; duration: number; params: { kf: string } }
type El = Record<string, unknown> & { id: string; children?: El[]; animation?: KeyframeMotion }

function scene(opts: { floor?: boolean; motion?: KeyframeMotion; asset?: string } = {}) {
  const g = assetElements(SVG, { width: 400 }).group as unknown as El
  // standing with its feet 100 px into the floor
  const fig: El = { ...g, id: 'man', assetId: opts.asset ?? ID, x: 800, y: 800 - Number(g.height) }
  if (opts.motion) fig.animation = opts.motion
  const floor: El = {
    id: 'floor',
    type: 'shape',
    shapeId: 'rect',
    x: 0,
    y: 700,
    width: 1920,
    height: 380,
    fill: '#c8a070',
  }
  const cam: El = {
    id: 'cam1',
    type: 'group',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    children: [...(opts.floor === false ? [] : [floor]), fig],
  }
  const t = {
    id: 't',
    width: 1920,
    height: 1080,
    pages: [{ background: '#e9edde', elements: [cam] }],
  }
  return { t, cam, fig }
}
const bottomOf = (fig: El) => Number(fig.y) + Number(fig.height)

describe('standing on the ground', () => {
  it('a standing figure gets a soft contact shadow under its feet, the floor darkened, just before it', () => {
    const { t, cam, fig } = scene()
    const [c] = addContacts(t, meta)
    expect(c!.surface).toBe('#c8a070')
    const ids = cam.children!.map((e) => e.id)
    expect(ids).toEqual(['floor', 'man-cs', 'man-cs2', 'man'])
    const shadow = cam.children![1]!
    expect(shadow.fill).toBe(darker('#c8a070', 0.45))
    expect(Number(shadow.opacity)).toBeLessThan(0.25)
    // under the feet: its middle at the figure's bottom, flat and about as wide as the feet
    const mid = Number(shadow.y) + Number(shadow.height) / 2
    expect(Math.abs(mid - bottomOf(fig))).toBeLessThan(Number(shadow.height))
    expect(Number(shadow.height)).toBeLessThan(Number(shadow.width) / 4)
  })

  it('the shadow follows the figure sideways and stays on the ground when it jumps', () => {
    const kf = [
      { offset: 0, x: 0, y: 0 },
      { offset: 1, x: 300, y: -120, rotate: 10 },
    ]
    const motion: KeyframeMotion = {
      effect: 'keyframes',
      duration: 1000,
      params: { kf: JSON.stringify(kf) },
    }
    const { t, cam } = scene({ motion })
    addContacts(t, meta)
    const shadow = cam.children![1]!
    expect(JSON.parse(shadow.animation!.params.kf)).toEqual([
      { offset: 0, x: 0 },
      { offset: 1, x: 300 },
    ])
  })

  it('a figure with nothing under its feet gets a floor line across the scene', () => {
    const { t, cam, fig } = scene({ floor: false })
    const [c] = addContacts(t, meta)
    expect(c!.surface).toBeNull()
    const line = cam.children!.find((e) => e.id === 'man-floor-line')!
    expect(Number(line.width)).toBeGreaterThanOrEqual(1920)
    expect(Number(line.y)).toBeCloseTo(bottomOf(fig), 0)
  })

  it('a figure that does not stand gets nothing, and a second run adds nothing', () => {
    const cup = scene({ asset: 'objects-cup' })
    expect(addContacts(cup.t, meta)).toEqual([])
    const { t, cam } = scene()
    addContacts(t, meta)
    const once = cam.children!.length
    expect(addContacts(t, meta)).toEqual([])
    expect(cam.children!.length).toBe(once)
  })

  it('a figure whose shadow ids are taken gets none, and the writer never copies an existing element', () => {
    const { t, cam } = scene()
    const taken: El = { id: 'man-cs2', type: 'shape', shapeId: 'rect', x: 0, y: 0, width: 10, height: 10 }
    cam.children!.push(taken)
    const text = JSON.stringify(t, null, 2)
    const contacts = addContacts(t, meta)
    expect(contacts.flatMap((c) => c.added)).toEqual([])
    const out = JSON.parse(withInserted(text, t))
    const ids = out.pages[0].elements[0].children.map((e: El) => e.id)
    expect(ids.filter((id: string) => id === 'man-cs2')).toHaveLength(1)
    expect(out).toEqual(JSON.parse(text))
  })

  it('the writer inserts exactly the added shadows', () => {
    const { t } = scene()
    const text = JSON.stringify(t, null, 2)
    addContacts(t, meta)
    expect(JSON.parse(withInserted(text, t))).toEqual(JSON.parse(JSON.stringify(t)))
  })
})
