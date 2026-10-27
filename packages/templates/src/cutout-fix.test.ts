// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import { visibleRegion } from '../tools/images/cutout-core.mjs'
import {
  alphaGrid,
  applyEdits,
  assessPlacement,
  backingsBehind,
  circledEdit,
  cutoutName,
  cutSides,
  droppedContent,
  editText,
  fadeAlpha,
  flattenPage,
  hiddenShare,
  lookEdits,
  maskedEdit,
  nearGroundProblem,
  pictureProblem,
  placementProblem,
  regionCrop,
  ringsAround,
  shapedTagNames,
  shownPixels,
  sidesToFade,
  subImage,
} from '../tools/images/cutout-fix-core.mjs'
import { deleteAt, setAt } from '../tools/lib/json-text-edit.mjs'

type El = Record<string, unknown> & {
  id: string
  x: number
  y: number
  width: number
  height: number
}

const picture = (over: Record<string, unknown> = {}): El => ({
  id: 'pic',
  type: 'image',
  role: 'picture',
  x: 100,
  y: 100,
  width: 400,
  height: 400,
  src: 'asset:bowl.webp',
  cropX: 0.5,
  cropY: 0.5,
  cropScale: 1,
  radius: 'circle',
  naturalAspect: 1,
  ...over,
})
const ring = (id: string, over: Record<string, unknown> = {}): El => ({
  id,
  type: 'shape',
  shapeId: 'circle',
  deco: 'border',
  x: 90,
  y: 90,
  width: 420,
  height: 420,
  ...over,
})
const template = (elements: El[], over: Record<string, unknown> = {}) => ({
  id: 't',
  category: 'presentation',
  width: 1000,
  height: 800,
  tags: ['bowls', 'shaped pictures'],
  looks: ['illustration', 'shaped-pictures'],
  i18n: { fr: { tags: ['bols', 'images découpées'] } },
  pages: [{ id: 'p1', background: '#ffffff', elements }],
  ...over,
})
const flatOf = (t: ReturnType<typeof template>) => flattenPage(t.pages[0], 0)
/** a square alpha plane with an opaque block */
const block = (size: number, x0: number, y0: number, x1: number, y1: number) => {
  const a = new Uint8Array(size * size)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * size + x] = 255
  return a
}

describe('json text edits', () => {
  const text = '{\n  "a": 1,\n  "b": {"x": 1.0, "y": [1, 2, 3]},\n  "c": "keep  this"\n}\n'

  it('a text edit keeps every other byte', () => {
    const out = setAt(text, ['b', 'x'], 2)
    expect(out).toBe(text.replace('"x": 1.0', '"x": 2'))
    expect(setAt(text, ['a'], { k: 'v' })).toBe(text.replace('"a": 1', '"a": {\n    "k": "v"\n  }'))
  })

  it('a deleted key or item takes its comma with it', () => {
    expect(deleteAt(text, ['b', 'y', 1])).toBe(text.replace('[1, 2, 3]', '[1, 3]'))
    expect(deleteAt(text, ['b', 'y', 0])).toBe(text.replace('[1, 2, 3]', '[2, 3]'))
    expect(deleteAt(text, ['a'])).toBe(text.replace('  "a": 1,\n', ''))
    expect(deleteAt(text, ['c'])).toBe(text.replace(',\n  "c": "keep  this"', ''))
    expect(deleteAt('{"l": [7]}', ['l', 0])).toBe('{"l": []}')
  })

  it("a new key copies the object's layout", () => {
    expect(setAt(text, ['d'], [1])).toBe(
      text.replace('this"\n}', 'this",\n  "d": [\n    1\n  ]\n}'),
    )
    expect(setAt(text, ['b', 'z'], 'rgba(0,0,0,0.3)')).toBe(
      text.replace('[1, 2, 3]}', '[1, 2, 3], "z": "rgba(0,0,0,0.3)"}'),
    )
  })
})

describe('placement', () => {
  it('the crop shows just a part of the picture', () => {
    const region = { x0: 0.2, y0: 0.1, x1: 0.6, y1: 0.9 }
    const crop = regionCrop(region)
    // a box of the region's aspect (picture 1000 × 1000: 400 × 800) shows exactly the region
    const shown = visibleRegion({ width: 200, height: 400, naturalAspect: 1, ...crop })
    expect(shown.x0).toBeCloseTo(0.2, 3)
    expect(shown.y0).toBeCloseTo(0.1, 3)
    expect(shown.x1).toBeCloseTo(0.6, 3)
    expect(shown.y1).toBeCloseTo(0.9, 3)
    expect(regionCrop({ x0: 0, y0: 0, x1: 1, y1: 1 })).toEqual({
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
    })
  })

  it('rings are concentric circles without a role', () => {
    const t = template([
      ring('disc', { deco: 'card', fill: '#eee' }),
      ring('far', { x: 400, y: 400 }),
      ring('big', { x: 0, y: 0, width: 700, height: 700 }),
      ring('rolled', { role: 'picture' }),
      ring('square', { shapeId: 'rect' }),
      picture(),
      ring('outline'),
      ring('echo', { x: 150, y: 150 }),
    ])
    const flat = flatOf(t)
    const pic = flat.find((f: { el: El }) => f.el.id === 'pic')
    expect(ringsAround(pic, flat).map((f: { el: El }) => f.el.id)).toEqual([
      'disc',
      'outline',
      'echo',
    ])
  })

  it('a transparent picture in a circle shrinks to its object', () => {
    // the object fills the middle half of a 1000 × 1000 picture, shown in a 400 px box at (100, 100)
    const t = template([
      {
        id: 'g',
        type: 'group',
        x: 50,
        y: 0,
        width: 600,
        height: 600,
        children: [picture({ x: 50, y: 100 })],
      },
    ])
    const pic = flatOf(t).find((f: { el: El }) => f.el.id === 'pic')
    const edit = circledEdit(pic, { x: 250, y: 250, width: 500, height: 500 }, 1000, 1000)
    expect(edit.box).toEqual({ x: 200, y: 200, width: 200, height: 200 })
    // in the group's coordinates
    expect(edit.set).toMatchObject({
      x: 150,
      y: 200,
      width: 200,
      height: 200,
      radius: 0,
      cropScale: 2,
    })
    expect(edit.set.cropX).toBeCloseTo(0.5)
    expect(edit.unset).toEqual([])
  })

  it('a masked picture becomes its cut-out where the object showed', () => {
    const pic = flatOf(
      template([picture({ mask: 'circle', borderColor: '#fff', borderWidth: 4 })]),
    )[0]
    const edit = maskedEdit(pic, {
      name: 'bowl-cut.webp',
      keep: { x: 100, y: 300, width: 800, height: 400 },
      imgW: 1000,
      imgH: 1000,
      photo: false,
    })
    expect(edit.set).toMatchObject({
      x: 140,
      y: 220,
      width: 320,
      height: 160,
      src: 'asset:bowl-cut.webp',
      naturalAspect: 2,
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
      radius: 0,
    })
    expect(edit.unset).toEqual(['mask', 'borderColor', 'borderWidth'])
  })

  it('only a photo gets a shadow', () => {
    const pic = flatOf(template([picture()]))[0]
    const args = {
      name: 'b-cut.webp',
      keep: { x: 0, y: 0, width: 1000, height: 1000 },
      imgW: 1000,
      imgH: 1000,
    }
    expect(maskedEdit(pic, { ...args, photo: false }).set.shadow).toBeUndefined()
    expect(maskedEdit(pic, { ...args, photo: true }).set.shadow).toEqual({
      x: 0,
      y: 10,
      blur: 20,
      color: 'rgba(0,0,0,0.28)',
    })
  })

  it('an object off the page or over text is skipped', () => {
    const grid = alphaGrid(block(10, 0, 0, 10, 10), 10, 10)
    const old = { x: 100, y: 100, width: 200, height: 200, ellipse: true, ground: true }
    const base = { grid, old, texts: [], pageWidth: 1000, pageHeight: 800 }
    const inPlace = assessPlacement({ ...base, box: { x: 130, y: 130, width: 140, height: 140 } })
    expect(placementProblem(inPlace)).toBeNull()
    const off = assessPlacement({ ...base, box: { x: -50, y: 130, width: 140, height: 140 } })
    expect(off.offPage).toBeGreaterThan(0.3)
    expect(placementProblem(off)).toMatch(/off the page/)
    const texts = [
      { id: 'under', x: 150, y: 150, width: 100, height: 20 },
      { id: 'beside', x: 280, y: 120, width: 300, height: 100 },
    ]
    const over = assessPlacement({
      ...base,
      texts,
      box: { x: 100, y: 100, width: 300, height: 200 },
    })
    // text the circle already covered does not count; text beside it does
    expect(over.text.id).toBe('beside')
    expect(placementProblem(over)).toMatch(/text beside/)
  })

  it('a detail shown in a circle is skipped', () => {
    const grid = alphaGrid(block(10, 0, 0, 10, 10), 10, 10)
    const old = { x: 100, y: 100, width: 100, height: 100, ellipse: true, ground: true }
    const a = assessPlacement({
      grid,
      old,
      texts: [],
      pageWidth: 1000,
      pageHeight: 800,
      box: { x: 50, y: 50, width: 200, height: 200 },
    })
    expect(a.revealed).toBeGreaterThan(0.7)
    expect(placementProblem(a)).toMatch(/hidden/)
  })

  it('a cut-out that drops part of the picture is skipped', () => {
    // 100 × 100: white ground, a red object kept in the middle, a blue drawing dropped beside it
    const size = 100
    const rgba = new Uint8Array(size * size * 4).fill(255)
    const paint = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      rgb: number[],
      alpha: number,
    ) => {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) rgba.set([...rgb, alpha], (y * size + x) * 4)
    }
    for (let i = 0; i < size * size; i++) rgba[i * 4 + 3] = 0
    paint(40, 40, 60, 60, [200, 30, 30], 255)
    const whole = { x0: 0, y0: 0, x1: 1, y1: 1 }
    expect(droppedContent(rgba, size, size, whole, true)).toBe(0)
    paint(10, 25, 38, 75, [30, 60, 200], 0)
    const share = droppedContent(rgba, size, size, whole, true)
    expect(share).toBeGreaterThan(0.15)
    expect(
      placementProblem({
        object: 1,
        offPage: 0,
        revealed: 0,
        text: { id: null, share: 0 },
        dropped: share,
      }),
    ).toMatch(/drops/)
  })

  it('a side the object runs into fades unless it lies on the page edge', () => {
    const size = 100
    const alpha = block(size, 30, 40, 70, 100)
    expect(cutSides(alpha, size, size)).toEqual(['bottom'])
    const keep = { x: 28, y: 38, width: 44, height: 62 }
    const at = (y: number) => ({
      box: { x: 100, y, width: 44, height: 62 },
      keep,
      imgW: 100,
      imgH: 100,
      pageWidth: 1000,
      pageHeight: 800,
    })
    expect(sidesToFade(['bottom'], at(100))).toEqual(['bottom'])
    expect(sidesToFade(['bottom'], at(738))).toEqual([])
    const faded = fadeAlpha(alpha, size, size, ['bottom'], 0.1)
    expect(faded[99 * size + 50]).toBe(0)
    expect(faded[95 * size + 50]).toBeLessThan(255)
    expect(faded[60 * size + 50]).toBe(255)
  })

  it('pictures the scan flagged are left alone when rotated, flipped or a scene', () => {
    const scenes = /^people\//
    const at = (over: Record<string, unknown>, rotated = false) => ({ el: picture(over), rotated })
    expect(pictureProblem(at({}, true), 'masked-object')).toBe('rotated')
    expect(pictureProblem(at({ flipH: true }), 'masked-object')).toBe('flipped')
    expect(pictureProblem(at({ mask: 'blob-1' }), 'masked-object')).toMatch(/not a circle/)
    expect(pictureProblem(at({}), 'masked-object', { subject: 'people/portrait', scenes })).toMatch(
      /scene/,
    )
    expect(pictureProblem(at({}), 'masked-object', { subject: 'food/bowl', scenes })).toBeNull()
  })
})

describe('near-ground', () => {
  const rect = (over: Record<string, unknown> = {}) =>
    picture({ radius: 12, naturalAspect: 1.5, ...over })
  const shape = (id: string, over: Record<string, unknown> = {}): El => ({
    id,
    type: 'shape',
    shapeId: 'rect',
    x: 100,
    y: 100,
    width: 400,
    height: 400,
    fill: '#f4efe6',
    ...over,
  })

  it('near-ground takes plain rectangular pictures only', () => {
    const scenes = /^people\//
    const patterns = /^abstract\//
    const at = (over: Record<string, unknown>) => ({ el: rect(over), rotated: false })
    const opts = (subject: string) => ({ subject, scenes, patterns })
    expect(pictureProblem(at({}), 'near-ground', opts('food/dishes'))).toBeNull()
    expect(pictureProblem(at({ radius: 'circle' }), 'near-ground', opts(''))).toMatch(/shaped/)
    expect(pictureProblem(at({ mask: 'blob-1' }), 'near-ground', opts(''))).toMatch(/shaped/)
    expect(pictureProblem(at({}), 'near-ground', opts('people/portrait'))).toMatch(/scene/)
    expect(pictureProblem(at({}), 'near-ground', opts('abstract/texture-pattern'))).toMatch(
      /pattern/,
    )
    expect(pictureProblem({ el: rect(), rotated: true }, 'near-ground', opts(''))).toBe('rotated')
  })

  it('a see-through shape over the picture or text under it is skipped', () => {
    const problem = (els: El[]) => {
      const flat = flatOf(template(els))
      return nearGroundProblem(
        flat.find((f: { el: El }) => f.el.id === 'pic'),
        flat,
      )
    }
    expect(problem([rect(), shape('band', { height: 60, fill: '#123456' })])).toBeNull()
    expect(problem([rect(), shape('scrim', { fill: 'rgba(0,0,0,0.4)' })])).toMatch(/see-through/)
    expect(problem([rect(), shape('veil', { opacity: 0.5, height: 100 })])).toMatch(/see-through/)
    expect(
      problem([rect(), shape('grad', { fill: { type: 'linear', stops: [] }, height: 200 })]),
    ).toMatch(/see-through/)
    // a small badge over a corner does not count
    expect(problem([rect(), shape('dot', { width: 30, height: 30, opacity: 0.5 })])).toBeNull()
    const text = { id: 'cap', type: 'text', x: 120, y: 300, width: 200, height: 40 }
    expect(problem([text, rect()])).toMatch(/text cap under/)
    expect(problem([rect(), text])).toBeNull()
  })

  it('only the part the element showed is cut out', () => {
    // a 1500 × 1000 picture in a 400 × 400 box: the middle 1000 × 1000 shows
    const t = template([rect({ x: 100, y: 100 })])
    const pic = flatOf(t)[0]
    expect(shownPixels(pic, 1500, 1000, 1000, 800)).toEqual({
      x: 250,
      y: 0,
      width: 1000,
      height: 1000,
    })
    // the page cuts the box's left 100 px: a quarter of what showed
    const off = flatOf(template([rect({ x: -100, y: 100 })]))[0]
    expect(shownPixels(off, 1500, 1000, 1000, 800)).toEqual({
      x: 500,
      y: 0,
      width: 750,
      height: 1000,
    })
    const rgba = new Uint8Array(4 * 4 * 4)
    for (let i = 0; i < 16; i++) rgba[i * 4] = i
    const part = subImage(rgba, 4, { x: 1, y: 2, width: 2, height: 2 })
    expect([...part].filter((_, i) => i % 4 === 0)).toEqual([9, 10, 13, 14])
  })

  it('a near-ground picture becomes its cut-out inside its old box', () => {
    const pic = flatOf(template([rect({ borderColor: '#fff', borderWidth: 2 })]))[0]
    // the shown part is x 250–1250 of 1500; the object's kept box lies inside it
    const edit = maskedEdit(pic, {
      name: 'bowl-cut.webp',
      keep: { x: 450, y: 200, width: 500, height: 600 },
      imgW: 1500,
      imgH: 1000,
      photo: false,
    })
    expect(edit.box).toEqual({ x: 180, y: 180, width: 200, height: 240 })
    expect(edit.set).toMatchObject({ src: 'asset:bowl-cut.webp', radius: 0, cropScale: 1 })
    expect(edit.unset).toEqual(['borderColor', 'borderWidth'])
  })

  it("backing rectangles of the picture's size go", () => {
    const t = template([
      shape('panel', { x: 0, y: 0, width: 1000, height: 800 }),
      shape('card', { x: 60, y: 60, width: 480, height: 480 }),
      shape('back'),
      shape('echo', { x: 120, y: 120, shapeId: 'rounded-rect' }),
      shape('named', { role: 'picture' }),
      shape('dot', { shapeId: 'circle' }),
      rect(),
      shape('over'),
    ])
    const flat = flatOf(t)
    const pic = flat.find((f: { el: El }) => f.el.id === 'pic')
    expect(backingsBehind(pic, flat).map((f: { el: El }) => f.el.id)).toEqual(['back', 'echo'])
  })

  it('a cut-out name is never taken twice', () => {
    expect(cutoutName('bowl.webp', new Set())).toBe('bowl-cut.webp')
    expect(cutoutName('bowl.webp', new Set(['bowl-cut.webp']))).toBe('bowl-cut-2.webp')
    expect(cutoutName('bowl.png', new Set(['bowl-cut.webp', 'bowl-cut-2.webp']))).toBe(
      'bowl-cut-3.webp',
    )
  })

  it('the object outside the shown part counts as hidden', () => {
    const alpha = block(10, 0, 0, 10, 4)
    expect(hiddenShare(alpha, 10, 10, { x: 0, y: 0, width: 10, height: 10 })).toBe(0)
    expect(hiddenShare(alpha, 10, 10, { x: 0, y: 0, width: 5, height: 10 })).toBe(0.5)
    expect(hiddenShare(new Uint8Array(100), 10, 10, { x: 0, y: 0, width: 5, height: 5 })).toBe(0)
  })
})

describe('template edits', () => {
  it('the shaped-pictures look and its tags go with the last shaped picture', () => {
    const t = template([picture()])
    const names = shapedTagNames(
      [t, template([], { id: 't2', i18n: { fr: { tags: ['x', 'Images découpées'] } } })],
      { zh: ['异形图片'] },
    )
    expect([...names.get('fr')]).toEqual(['images découpées'])
    expect([...names.get('zh')]).toEqual(['异形图片'])
    expect(lookEdits(t, names)).toEqual([])
    const flat = applyEdits(t, [{ page: 1, id: 'pic', set: { radius: 0 } }])
    const ops = lookEdits(flat, names)
    const out = applyEdits(flat, ops)
    expect(out.looks).toEqual(['illustration'])
    expect(out.tags).toEqual(['bowls'])
    expect(out.i18n.fr.tags).toEqual(['bols'])
  })

  it('the edited text parses to the edited template', () => {
    const t = template([
      ring('disc'),
      picture({ mask: 'circle', filters: { blur: 0 } }),
      ring('outline'),
    ])
    const text = JSON.stringify(t, null, 2).replace('"naturalAspect": 1', '"naturalAspect": 1.0')
    const ops = [
      {
        page: 1,
        id: 'pic',
        set: {
          x: 120,
          src: 'asset:bowl-cut.webp',
          shadow: { x: 0, y: 4, blur: 8, color: 'rgba(0,0,0,0.28)' },
        },
        unset: ['mask'],
      },
      { page: 1, id: 'disc', remove: true },
      { page: 1, id: 'outline', remove: true },
      { removeItems: ['looks'], names: ['shaped-pictures'] },
    ]
    const out = editText(text, ops)
    expect(JSON.parse(out)).toEqual(applyEdits(t, ops))
    // untouched keys keep their spelling
    expect(out).toContain('"naturalAspect": 1.0')
    expect(out).toContain('"filters": {\n')
    expect(() => editText(text, [{ page: 1, id: 'nope', remove: true }])).toThrow(/no element/)
  })
})
