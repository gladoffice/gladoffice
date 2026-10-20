// SPDX-License-Identifier: MIT
// tools/infer-deco.mjs proposes decoration kinds from geometry, fills, picture words and page
// order, and writes them into the template's JSON without reformatting it
// (docs/spec/template-semantics.md, Decoration inference).
import { describe, expect, it } from 'vitest'
import { DECO_CONFIDENT, inferDeco } from '../tools/infer-deco-core.mjs'
import { planDeco, writeDeco } from '../tools/infer-deco-write.mjs'

type El = Record<string, unknown>
type Result = { deco?: string; ornamentKind?: string; confidence: number; reason: string }

const base = (id: string, type: string, x: number, y: number, w: number, h: number) => ({
  id,
  type,
  x,
  y,
  width: w,
  height: h,
  rotation: 0,
  opacity: 1,
})
const shape = (id: string, x: number, y: number, w: number, h: number, extra: El = {}) => ({
  ...base(id, 'shape', x, y, w, h),
  shapeId: 'rect',
  fill: '#336699',
  strokeWidth: 0,
  ...extra,
})
const line = (id: string, x: number, y: number, w: number, extra: El = {}) => ({
  ...base(id, 'line', x, y, w, 4),
  stroke: '#222222',
  strokeWidth: 2,
  strokeStyle: 'solid',
  startCap: 'none',
  endCap: 'none',
  ...extra,
})
const text = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  value: string,
  extra: El = {},
) => ({
  ...base(id, 'text', x, y, w, h),
  text: value,
  fontFamily: 'Inter',
  fontSize: 24,
  fontWeight: 400,
  color: '#111111',
  ...extra,
})
const image = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  src = '',
  extra: El = {},
) => ({
  ...base(id, 'image', x, y, w, h),
  src,
  cropX: 0.5,
  cropY: 0.5,
  cropScale: 1,
  radius: 0,
  filters: {},
  ...extra,
})

const W = 1000
const H = 1400
const infer = (elements: El[], asset?: (src: string) => El | undefined) =>
  inferDeco({ elements }, { width: W, height: H, asset }) as Map<string, Result>
const kind = (r?: Result) =>
  r?.deco ? `${r.deco}${r.ornamentKind ? `/${r.ornamentKind}` : ''}` : undefined
const sure = (m: Map<string, Result>, id: string) =>
  m.get(id)!.confidence >= DECO_CONFIDENT ? kind(m.get(id)) : `${kind(m.get(id))}?`

describe('infer-deco', () => {
  it('a page-filling shape is the ground and a translucent shape over a picture is a scrim', () => {
    const m = infer([
      shape('bg', 0, 0, W, H),
      image('photo', 0, 0, W, 700, '', { role: 'picture' }),
      shape('scrim', 0, 0, W, 700, { fill: 'rgba(0,0,0,0.4)' }),
      text('title', 80, 900, 840, 100, 'Harbour nights', { role: 'title' }),
    ])
    expect(sure(m, 'bg')).toBe('ground')
    expect(sure(m, 'scrim')).toBe('ground')
    // content gets nothing
    expect(m.has('title')).toBe(false)
    expect(m.has('photo')).toBe(false)
  })

  it('a shape behind content is a card and behind one short text an accent', () => {
    const m = infer([
      shape('panel', 80, 200, 840, 500, { fill: '#f4efe6' }),
      text('heading', 120, 240, 760, 60, 'What we do', { role: 'heading' }),
      text('body', 120, 320, 760, 200, 'We restore boats and teach the trade.', { role: 'body' }),
      shape('button', 120, 600, 240, 64, { shapeId: 'pill' }),
      text('cta', 140, 612, 200, 40, 'Book a visit', { role: 'cta' }),
      shape('dot', 900, 1200, 40, 40, { shapeId: 'circle' }),
      shape('arrow', 320, 620, 24, 24, { shapeId: 'arrow-right' }),
      // a band from edge to edge is a panel even when it holds one short line
      shape('band', 0, 1300, W, 100),
      text('thanks', 300, 1330, 400, 40, 'With love, the Reyes family', { role: 'footer' }),
    ])
    expect(sure(m, 'panel')).toBe('card')
    expect(sure(m, 'band')).toBe('card')
    // the arrow on a button is its mark
    expect(sure(m, 'arrow')).toBe('accent')
    expect(sure(m, 'button')).toBe('accent')
    expect(sure(m, 'dot')).toBe('accent')
  })

  it('lines are dividers, connectors or rails', () => {
    const m = infer([
      line('rule', 80, 300, 840),
      line('arrow', 80, 500, 300, { endCap: 'arrow' }),
      // a rail with three like nodes on it
      line('rail', 100, 800, 800),
      shape('n1', 90, 790, 24, 24, { shapeId: 'circle' }),
      shape('n2', 490, 790, 24, 24, { shapeId: 'circle' }),
      shape('n3', 880, 790, 24, 24, { shapeId: 'circle' }),
      // a short line joining two boxes
      shape('a', 100, 1000, 120, 120),
      shape('b', 400, 1000, 120, 120),
      line('link', 220, 1058, 180),
    ])
    expect(sure(m, 'rule')).toBe('divider')
    expect(sure(m, 'arrow')).toBe('connector')
    expect(sure(m, 'rail')).toBe('connector')
    expect(sure(m, 'link')).toBe('connector')
  })

  it('slanted lines joined end to end are a drawing', () => {
    const m = infer([
      // a chart line in two segments: the first ends where the second starts
      line('seg-1', 150, 498, 100, { rotation: 30 }),
      line('seg-2', 150 + 50 * Math.sqrt(3), 498, 100, { rotation: -30 }),
      // a slanted line on its own stays an unsure divider
      line('slash', 600, 900, 100, { rotation: 30 }),
      // a slanted line meeting a straight rule is not a drawing
      line('base', 100, 1200, 300),
      line('lean', 393, 1225, 100, { rotation: 30 }),
    ])
    expect(sure(m, 'seg-1')).toBe('drawing')
    expect(sure(m, 'seg-2')).toBe('drawing')
    expect(sure(m, 'slash')).toBe('divider?')
    expect(sure(m, 'lean')).toBe('divider?')
  })

  it('outlines are borders and open paths ornament lines', () => {
    const m = infer([
      shape('frame', 30, 30, W - 60, H - 60, {
        fill: 'transparent',
        stroke: '#222',
        strokeWidth: 3,
      }),
      shape('double', 50, 50, W - 100, H - 100, { shapeId: 'frame-border', fill: '#c9a227' }),
      shape('squiggle', 300, 400, 400, 40, {
        fill: 'transparent',
        stroke: '#e0115f',
        strokeWidth: 4,
        path: 'M0 52 C8 44 15 58 24 49 S38 41 47 53 S63 60 71 47 S86 42 100 51',
      }),
      shape('route', 100, 900, 800, 200, {
        fill: 'transparent',
        stroke: '#2e86ab',
        strokeWidth: 5,
        path: 'M0 50 C25 0 25 100 50 50 S75 0 100 50',
      }),
      text('title', 100, 200, 800, 120, 'Spring fair', { role: 'title' }),
    ])
    expect(sure(m, 'frame')).toBe('border')
    expect(sure(m, 'double')).toBe('border')
    expect(sure(m, 'squiggle')).toBe('ornament-line')
    expect(sure(m, 'route')).toBe('connector')
  })

  it('ornament shapes, signs and pictures get their ornament kind', () => {
    const assets: Record<string, El> = {
      'asset:lace-corner.webp': { kind: 'illustration', prompt: 'Subject: lace corner piece.' },
      'asset:floral-flourish.webp': { kind: 'illustration', prompt: 'Subject: a floral flourish.' },
      'asset:ivy-border.webp': { kind: 'illustration', prompt: 'Subject: an ivy border strip.' },
    }
    const m = infer(
      [
        shape('star', 500, 600, 40, 40, { shapeId: 'star-5' }),
        shape('edge', 0, 0, W, 60, { shapeId: 'scalloped-edge' }),
        text('fleuron', 420, 700, 160, 40, '✦ ❦ ✦'),
        text('quote-mark', 100, 900, 80, 120, '“'),
        image('corner', 0, 0, 160, 160, 'asset:lace-corner.webp'),
        image('flourish', 300, 1000, 400, 60, 'asset:floral-flourish.webp'),
        image('ivy', 0, 1300, W, 100, 'asset:ivy-border.webp'),
        // the parts of a drawing are not stickers
        shape('moon', 600, 100, 300, 300, { shapeId: 'circle' }),
        shape('crater-1', 650, 150, 40, 40, { shapeId: 'circle' }),
        shape('crater-2', 750, 200, 30, 30, { shapeId: 'circle' }),
        shape('crater-3', 700, 300, 30, 30, { shapeId: 'circle' }),
        shape('crater-4', 800, 300, 20, 20, { shapeId: 'circle' }),
        shape('spark', 820, 160, 30, 30, { shapeId: 'sparkle' }),
      ],
      (src) => assets[src],
    )
    expect(sure(m, 'star')).toBe('ornament/sticker')
    expect(sure(m, 'edge')).toBe('ornament/edge')
    expect(sure(m, 'fleuron')).toBe('ornament/divider')
    expect(sure(m, 'quote-mark')).toBe('ornament/sticker')
    expect(sure(m, 'corner')).toBe('ornament/corner')
    expect(sure(m, 'flourish')).toBe('ornament/divider')
    expect(sure(m, 'ivy')).toBe('ornament/edge')
    expect(sure(m, 'spark')).toBe('accent')
  })

  it('a full-page texture picture at the bottom is the texture', () => {
    const assets: Record<string, El> = {
      'asset:kraft-paper.webp': { kind: 'texture', prompt: 'Subject: kraft paper grain.' },
      'asset:market-scene.webp': {
        kind: 'illustration',
        prompt: 'Subject: a market scene on handmade paper texture.',
      },
    }
    const m = infer(
      [
        image('paper', 0, 0, W, H, 'asset:kraft-paper.webp'),
        image('scene', 0, 0, W, H, 'asset:market-scene.webp'),
      ],
      (src) => assets[src],
    )
    expect(sure(m, 'paper')).toBe('texture')
    // a full picture whose prompt merely mentions paper is left for review
    expect(sure(m, 'scene')).toBe('undefined?')
  })

  it('text and groups holding content get no decoration kind', () => {
    const m = infer([
      text('day', 100, 100, 40, 40, '14'),
      text('blank', 100, 200, 300, 40, '______________'),
      {
        ...base('card', 'group', 100, 400, 400, 300),
        children: [
          shape('bg', 0, 0, 400, 300),
          text('t', 20, 20, 360, 40, 'Plan', { role: 'heading' }),
        ],
      },
      {
        ...base('corner-tl', 'group', 0, 0, 120, 120),
        children: [
          shape('leaf-a', 0, 0, 60, 60, { shapeId: 'leaf' }),
          shape('leaf-b', 50, 50, 60, 60, { shapeId: 'leaf' }),
        ],
      },
    ])
    expect(kind(m.get('day'))).toBeUndefined()
    expect(kind(m.get('blank'))).toBeUndefined()
    expect(kind(m.get('card'))).toBeUndefined()
    // the group's own children are looked at one by one
    expect(sure(m, 'bg')).toBe('card')
    // a group of decoration only is one piece, and its children get none
    expect(sure(m, 'corner-tl')).toBe('ornament/corner')
    expect(m.has('leaf-a')).toBe(false)
    // so does a group whose kind an author set
    const own = infer([
      {
        ...base('mark', 'group', 0, 0, 30, 30),
        deco: 'ornament',
        ornamentKind: 'sticker',
        children: [line('stroke', 0, 10, 20, { rotation: 30 })],
      },
    ])
    expect(own.size).toBe(0)
  })
})

const template = {
  id: 'poster-deco',
  name: 'Deco',
  category: 'poster',
  width: W,
  height: H,
  pages: [
    {
      id: 'p1',
      background: '#ffffff',
      elements: [
        shape('bg', 0, 0, W, H),
        text('title', 100, 100, 800, 120, 'Spring fair', { role: 'title' }),
        line('rule', 100, 260, 800),
        shape('star', 500, 600, 40, 40, { shapeId: 'star-5' }),
        shape('own', 100, 1200, 300, 80, { deco: 'accent' }),
        shape('frame', 30, 30, W - 60, H - 60, {
          fill: 'transparent',
          stroke: '#222',
          strokeWidth: 1.0,
        }),
      ],
    },
  ],
}

const kindsOf = (t: { pages: { elements: El[] }[] }) =>
  Object.fromEntries(
    t.pages[0].elements.map((el) => [
      el.id,
      el.deco ? `${el.deco}${el.ornamentKind ? `/${el.ornamentKind}` : ''}` : undefined,
    ]),
  )

describe('writing decoration kinds', () => {
  const layouts = [
    JSON.stringify(template, null, 2) + '\n',
    // one element per line, with a float written as "1.0"
    JSON.stringify(template, null, 2)
      .replace(/\{\n\s+"id": "(bg|title|rule|star|own|frame)"[\s\S]*?\n\s+\}/g, (m) =>
        JSON.stringify(JSON.parse(m)).replace(/":/g, '": ').replace(/,"/g, ', "'),
      )
      .replace('"strokeWidth": 1,', '"strokeWidth": 1.0,') + '\n',
  ]

  it('writes decoration kinds into either file layout without changing anything else', () => {
    for (const before of layouts) {
      const after = writeDeco(before, planDeco(JSON.parse(before)))
      expect(kindsOf(JSON.parse(after))).toEqual({
        bg: 'ground',
        title: undefined,
        rule: 'divider',
        star: 'ornament/sticker',
        own: 'accent',
        frame: 'border',
      })
      // taking the added fields out gives the file back byte for byte
      const added = /"(deco|ornamentKind)": "[a-z-]+",\s*/g
      expect(after.replace(added, '')).toBe(before.replace(added, ''))
      if (before.includes('1.0')) expect(after).toContain('"strokeWidth": 1.0')
      // a second run adds nothing
      expect(writeDeco(after, planDeco(JSON.parse(after)))).toBe(after)
    }
  })

  it('keeps authored kinds and applies reviewed decisions', () => {
    const before = layouts[0]!
    const after = writeDeco(
      before,
      planDeco(JSON.parse(before), {
        decisions: {
          'poster-deco/p1/star': 'ornament/corner',
          'poster-deco/p1/rule': null,
          'poster-deco/p1/own': 'card',
        },
      }),
    )
    expect(kindsOf(JSON.parse(after))).toMatchObject({
      star: 'ornament/corner',
      rule: undefined,
      own: 'accent',
    })
  })

  it('refreshes inferred kinds while keeping authored ones', () => {
    const authored = structuredClone(template)
    ;(authored.pages[0].elements[2] as El).deco = 'connector'
    const current = structuredClone(template) as typeof template
    Object.assign(current.pages[0].elements[0], { deco: 'card' })
    Object.assign(current.pages[0].elements[3], { deco: 'ornament', ornamentKind: 'corner' })
    Object.assign(current.pages[0].elements[2], { deco: 'divider' })
    const before = JSON.stringify(current, null, 2) + '\n'
    const after = writeDeco(before, planDeco(current, { authored }))
    expect(kindsOf(JSON.parse(after))).toEqual({
      bg: 'ground',
      title: undefined,
      rule: 'connector',
      star: 'ornament/sticker',
      own: 'accent',
      frame: 'border',
    })
    const strip = (s: string) =>
      s.replace(
        /,\s*"(deco|ornamentKind)":\s*"[a-z-]+"|"(deco|ornamentKind)":\s*"[a-z-]+",\s*/g,
        '',
      )
    expect(strip(after)).toBe(strip(before))
    expect(writeDeco(after, planDeco(JSON.parse(after), { authored }))).toBe(after)
  })
})
