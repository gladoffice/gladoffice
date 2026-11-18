// SPDX-License-Identifier: Apache-2.0
// The motion checker's framing at key moments (docs/spec/motion/checker.md, Framing at key
// moments): subject size, text size, the safe margin and labels, on tiny documents.
import { describe, expect, it } from 'vitest'
import type {
  CanvasElement,
  Captions,
  ElementAnimation,
  GroupElement,
  Page,
  TextElement,
} from '../types'
import { createShape, createText } from '../utils/factory'
import { motionCheck, type MotionCheckId } from './motion-check'

type Scene = Partial<Page> & { elements: CanvasElement[]; advanceAfter: number }

const doc = (scenes: Scene[], size: [number, number] = [1920, 1080], captions?: Captions) => ({
  width: size[0],
  height: size[1],
  pages: scenes.map((s, i) => ({ id: `p${i}`, background: '#ffffff', ...s })) as Page[],
  ...(captions ? { captions } : {}),
})

const box = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  animations: ElementAnimation[] = [],
) => createShape({ id, x, y, width, height, fill: '#336699', animations })

const label = (id: string, text: string, x: number, y: number, over: Partial<TextElement> = {}) =>
  createText({ id, text, x, y, width: 300, height: 40, fontSize: 32, role: 'label', ...over })

/** an end card: one big text (the checks leave the last scene's subject out) */
const endCard = (): Scene => ({
  advanceAfter: 3000,
  elements: [
    createText({
      id: 'end',
      text: 'The end',
      x: 400,
      y: 400,
      width: 1000,
      height: 120,
      fontSize: 96,
    }),
  ],
})

const of = (d: ReturnType<typeof doc>, check: MotionCheckId) =>
  motionCheck(d).findings.filter((f) => f.check === check)

describe('framing at key moments', () => {
  it('a small subject at the hold warns and a large or wide one does not', () => {
    const small = of(
      doc([{ advanceAfter: 3000, elements: [box('s', 800, 400, 200, 200)] }, endCard()]),
      'subject-size',
    )
    expect(small).toHaveLength(1)
    expect(small[0]).toMatchObject({ level: 'warn', scene: 0, ids: ['s'] })
    expect(small[0]!.at).toBe(1500)
    expect(
      of(
        doc([{ advanceAfter: 3000, elements: [box('s', 800, 300, 300, 420)] }, endCard()]),
        'subject-size',
      ),
    ).toEqual([])
    expect(
      of(
        doc([{ advanceAfter: 3000, elements: [box('s', 400, 400, 900, 200)] }, endCard()]),
        'subject-size',
      ),
    ).toEqual([])
    // the largest unit is the subject; a text-only shot and the end card have none
    expect(
      of(
        doc([
          {
            advanceAfter: 3000,
            elements: [box('dot', 100, 100, 40, 40), box('s', 800, 300, 300, 420)],
          },
          endCard(),
        ]),
        'subject-size',
      ),
    ).toEqual([])
    expect(
      of(
        doc([endCard(), { advanceAfter: 3000, elements: [box('s', 800, 400, 100, 100)] }]),
        'subject-size',
      ),
    ).toEqual([])
  })

  it('key moments come from the scene notes', () => {
    // a 600 px subject shrinking to 0.3 over the first 2 s: small at the hold, large at 200 ms
    const shrink: ElementAnimation = {
      effect: 'keyframes',
      duration: 2000,
      delay: 0,
      trigger: 'auto',
      order: 0,
      at: 0,
      params: {
        kf: JSON.stringify([
          { offset: 0, scale: 1 },
          { offset: 1, scale: 0.3 },
        ]),
      },
    }
    const scene = (notes?: string): Scene => ({
      advanceAfter: 3000,
      ...(notes ? { notes } : {}),
      elements: [box('s', 700, 200, 600, 600, [shrink])],
    })
    expect(of(doc([scene(), endCard()]), 'subject-size')).toHaveLength(1)
    expect(of(doc([scene('key 200'), endCard()]), 'subject-size')).toEqual([])
    const both = of(doc([scene('key 200\nkey 2500'), endCard()]), 'subject-size')
    expect(both.map((f) => f.at)).toEqual([2500])
  })

  it("text under its role's size at 1080p warns, scaled by the short side", () => {
    const scene = (elements: CanvasElement[], size?: [number, number]) =>
      of(
        doc(
          [
            { advanceAfter: 3000, elements: [box('s', 600, 300, 400, 420), ...elements] },
            endCard(),
          ],
          size,
        ),
        'text-size',
      )
    expect(scene([label('a', 'Pump', 1200, 400, { fontSize: 20 })]).map((f) => f.ids)).toEqual([
      ['a'],
    ])
    expect(scene([label('a', 'Pump', 1200, 400, { fontSize: 30 })])).toEqual([])
    const title = (fontSize: number) =>
      createText({
        id: 't',
        text: 'Big',
        role: 'title',
        x: 200,
        y: 100,
        width: 600,
        height: 100,
        fontSize,
      })
    expect(scene([title(56)])).toHaveLength(1)
    expect(scene([title(72)])).toEqual([])
    const caption = (fontSize: number) =>
      createText({
        id: 'c',
        text: 'Shot on film',
        role: 'caption',
        x: 200,
        y: 900,
        width: 600,
        height: 50,
        fontSize,
      })
    expect(scene([caption(32)])).toHaveLength(1)
    expect(scene([caption(40)])).toEqual([])
    // vertical 1080 x 1920: the short side is 1080, so 30 px is still 30 px at 1080p
    expect(scene([label('a', 'Pump', 600, 1200, { fontSize: 30 })], [1080, 1920])).toEqual([])
    // 4K: 40 px is 20 px at 1080p
    expect(scene([label('a', 'Pump', 2400, 800, { fontSize: 40 })], [3840, 2160])).toHaveLength(1)
  })

  it('small captions warn', () => {
    const cues = [{ id: 'q', start: 0, end: 1000, text: 'Hello' }]
    const scenes = [{ advanceAfter: 3000, elements: [box('s', 600, 300, 400, 420)] }, endCard()]
    expect(of(doc(scenes, undefined, { cues, style: { size: 0.03 } }), 'text-size')).toHaveLength(1)
    expect(of(doc(scenes, undefined, { cues }), 'text-size')).toEqual([])
  })

  it('text inside the 5 % margin warns and a centred phrase in a wide box does not', () => {
    const scene = (t: TextElement) =>
      of(
        doc([{ advanceAfter: 3000, elements: [box('s', 600, 300, 400, 420), t] }, endCard()]),
        'safe-margin',
      )
    const near = scene(
      createText({ id: 'n', text: 'Edge', x: 20, y: 500, width: 400, height: 80, fontSize: 64 }),
    )
    expect(near).toHaveLength(1)
    expect(near[0]).toMatchObject({ level: 'warn', ids: ['n'] })
    expect(
      scene(
        createText({
          id: 'w',
          text: 'Hi',
          x: 0,
          y: 500,
          width: 1920,
          height: 80,
          fontSize: 64,
          align: 'center',
        }),
      ),
    ).toEqual([])
    expect(
      scene(
        createText({
          id: 'b',
          text: 'Low',
          x: 800,
          y: 1040,
          width: 400,
          height: 80,
          fontSize: 64,
          align: 'center',
        }),
      ),
    ).toHaveLength(1)
  })

  it('a label covering the element it labels warns', () => {
    const scene = (l: TextElement) =>
      of(
        doc([
          {
            advanceAfter: 3000,
            elements: [box('big', 1100, 200, 500, 500), box('valve', 500, 400, 100, 100), l],
          },
          endCard(),
        ]),
        'label-cover',
      )
    const over = scene(label('l', 'Pump A main', 500, 420, { width: 200 }))
    expect(over).toHaveLength(1)
    expect(over[0]!.ids).toEqual(['l', 'valve'])
    expect(scene(label('l', 'Pump A main', 620, 420, { width: 200 }))).toEqual([])
  })

  it('overlapping labels warn', () => {
    const scene = (b: TextElement) =>
      of(
        doc([
          {
            advanceAfter: 3000,
            elements: [box('s', 600, 300, 400, 420), label('a', 'Inlet', 1200, 400), b],
          },
          endCard(),
        ]),
        'label-overlap',
      )
    const hit = scene(label('b', 'Outlet', 1220, 410))
    expect(hit).toHaveLength(1)
    expect(hit[0]!.ids).toEqual(['a', 'b'])
    expect(scene(label('b', 'Outlet', 1200, 520))).toEqual([])
  })

  it("framing counts only what a group's clip leaves visible", () => {
    // the valve sits in a group whose left 60 % is clipped away, under a label
    const group = (over: Partial<GroupElement>): GroupElement => ({
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 1000,
      height: 1080,
      rotation: 0,
      opacity: 1,
      children: [box('valve', 500, 400, 100, 100)],
      ...over,
    })
    const scene = (g: GroupElement) =>
      of(
        doc([
          {
            advanceAfter: 3000,
            elements: [
              box('big', 1100, 200, 500, 500),
              g,
              label('l', 'Pump A main', 500, 420, { width: 200 }),
            ],
          },
          endCard(),
        ]),
        'label-cover',
      )
    expect(scene(group({})).map((f) => f.ids)).toEqual([['l', 'valve']])
    expect(scene(group({ clipShape: { inset: [0, 0, 0, 60] } }))).toEqual([])
    // a keyframes wipe that has ended on the same clip, held at the key moment
    const wipe: ElementAnimation = {
      effect: 'keyframes',
      duration: 500,
      delay: 0,
      trigger: 'auto',
      order: 0,
      at: 0,
      params: {
        kf: JSON.stringify([
          { offset: 0, inset: [0, 0, 0, 100] },
          { offset: 1, inset: [0, 0, 0, 60] },
        ]),
      },
    }
    expect(scene(group({ animations: [wipe] }))).toEqual([])
  })
})
