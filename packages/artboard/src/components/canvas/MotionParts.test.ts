// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What an element's effects add to it (docs/spec/motion.md, 9.7, Parts).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ElementAnimation, ImageElement } from '../../types'
import { createImage } from '../../utils/factory'
import MotionParts from './MotionParts.svelte'

// jsdom has no WebGL to draw a shader's still frame: a stand-in picture
vi.mock('../../animation/shader-still', async (load) => {
  const real = await load<typeof import('../../animation/shader-still')>()
  return {
    ...real,
    shaderLook: (el: Parameters<typeof real.shaderLook>[0]) => {
      const look = real.shaderLook(el)
      return look && { ...look, still: 'data:image/jpeg;base64,' }
    },
  }
})

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
})
const fx = (effect: string, trigger: ElementAnimation['trigger'] = 'auto') =>
  ({ effect, duration: 900, delay: 0, trigger, order: 0 }) as ElementAnimation

function partOf(el: ImageElement, part: string): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'))
  apps.push(mount(MotionParts, { target, props: { el } }))
  flushSync()
  return target.querySelector<HTMLElement>(`[data-motion-part="${part}"]`)!
}

describe('light on a cut-out picture', () => {
  const cutout = {
    ...createImage({ x: 0, y: 0, width: 400, height: 300, src: 'assets/vase.png' }),
    naturalAspect: 400 / 300,
  }

  it("the sheen and the turntable's glint are masked by the picture's alpha", () => {
    for (const [part, a] of [
      ['sheen', fx('sheen')],
      ['glint', fx('turntable-3d', 'loop')],
    ] as const) {
      const band = partOf({ ...cutout, animation: a }, part)
      const holder = band.parentElement!
      expect(holder.style.getPropertyValue('mask-image'), part).toContain('assets/vase.png')
      expect(holder.style.getPropertyValue('mask-size'), part).toBe('400px 300px')
    }
  })
})

describe('a route of several pieces', () => {
  it('ShapeBody draws each piece of a drawn outline as its own stroke part', async () => {
    const { default: ShapeBody } = await import('./ShapeBody.svelte')
    const { createShape } = await import('../../utils/factory')
    const el = {
      ...createShape({ x: 0, y: 0, width: 1000, height: 100 }),
      stroke: '#000',
      strokeWidth: 4,
      path: 'M0 50L50 50M60 50L100 50',
      animation: fx('route-draw'),
    }
    const target = document.body.appendChild(document.createElement('div'))
    apps.push(mount(ShapeBody, { target, props: { el } }))
    flushSync()
    const pieces = [...target.querySelectorAll('[data-motion-part^="piece-"]')]
    expect(pieces.map((p) => p.getAttribute('d'))).toEqual(['M0 50L50 50', 'M60 50L100 50'])
    // the whole outline keeps its fill and no stroke of its own
    expect(target.querySelector('[data-shape-d]')!.getAttribute('stroke')).toBe('none')
  })

  it('ShapeBody draws a dashed outline under a mask of its drawn pieces', async () => {
    const { default: ShapeBody } = await import('./ShapeBody.svelte')
    const { createShape } = await import('../../utils/factory')
    const el = {
      ...createShape({ x: 0, y: 0, width: 1000, height: 100 }),
      stroke: '#000',
      strokeWidth: 4,
      strokeStyle: 'dashed' as const,
      path: 'M0 50L50 50M60 50L100 50',
      animation: fx('route-draw'),
    }
    const target = document.body.appendChild(document.createElement('div'))
    apps.push(mount(ShapeBody, { target, props: { el } }))
    flushSync()
    const pieces = [...target.querySelectorAll('[data-motion-part^="piece-"]')]
    expect(pieces.map((p) => p.getAttribute('d'))).toEqual(['M0 50L50 50', 'M60 50L100 50'])
    // solid white in the mask, a little wider than the stroke they reveal
    const mask = pieces[0]!.closest('mask')!
    expect(mask).not.toBeNull()
    for (const p of pieces) {
      expect(p.parentElement).toBe(mask)
      expect(p.getAttribute('stroke')).toBe('#fff')
      expect(p.getAttribute('stroke-width')).toBe('6')
      expect(p.hasAttribute('stroke-dasharray')).toBe(false)
    }
    // the whole outline is stroked once with its dashes, through the mask; the filled
    // outline has no stroke of its own
    const dashed = [...target.querySelectorAll('[stroke-dasharray]:not([data-shape-d])')]
    expect(dashed).toHaveLength(1)
    expect(dashed[0]!.getAttribute('stroke-dasharray')).toBe('8 6')
    expect(dashed[0]!.getAttribute('d')).toBe('M0 50L50 50M60 50L100 50')
    expect(dashed[0]!.parentElement!.getAttribute('mask')).toBe(`url(#${mask.id})`)
    expect(target.querySelector('[data-shape-d]')!.getAttribute('stroke')).toBe('none')
    // one dashed piece is masked the same way
    const one = document.body.appendChild(document.createElement('div'))
    apps.push(mount(ShapeBody, { target: one, props: { el: { ...el, path: 'M0 50L100 50' } } }))
    flushSync()
    const piece = one.querySelector('[data-motion-part="piece-0"]')!
    expect(piece.closest('mask')).not.toBeNull()
    expect(one.querySelector('[data-motion-part="piece-1"]')).toBeNull()
    expect(one.querySelector('[data-shape-d]')!.getAttribute('stroke')).toBe('none')
    // and so is one drawn by a contour's rise (9.38)
    const rise = document.body.appendChild(document.createElement('div'))
    const contour = { ...el, animation: fx('contour-rise') }
    apps.push(mount(ShapeBody, { target: rise, props: { el: contour } }))
    flushSync()
    expect(rise.querySelectorAll('mask [data-motion-part^="piece-"]')).toHaveLength(2)
  })

  it("an outline drawn by pieces lies over a shader's still frame", async () => {
    const { default: ShapeBody } = await import('./ShapeBody.svelte')
    const { createShape } = await import('../../utils/factory')
    const base = {
      ...createShape({ x: 0, y: 0, width: 1000, height: 100 }),
      stroke: '#000',
      strokeWidth: 4,
      path: 'M0 50L50 50M60 50L100 50',
      animation: fx('route-draw'),
      animations: [{ ...fx('shader-bg', 'loop'), order: 1 }],
    }
    for (const el of [base, { ...base, strokeStyle: 'dashed' as const, path: 'M0 50L100 50' }]) {
      const target = document.body.appendChild(document.createElement('div'))
      apps.push(mount(ShapeBody, { target, props: { el } }))
      flushSync()
      const still = target.querySelector('[data-shader-still]')!
      expect(still).not.toBeNull()
      // the visible stroke: the pieces themselves, or the dashed outline under their mask
      const strokes = [...target.querySelectorAll('path[stroke]:not([data-shape-d])')].filter(
        (p) => p.getAttribute('stroke') !== 'none' && !p.closest('mask'),
      )
      expect(strokes.length, el.path).toBeGreaterThan(0)
      for (const s of strokes)
        expect(still.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING, el.path).toBe(
          Node.DOCUMENT_POSITION_FOLLOWING,
        )
    }
  })
})

describe('sheen on text (docs/spec/motion.md, 9.20)', () => {
  const mounted = async (el: object) => {
    const target = document.body.appendChild(document.createElement('div'))
    apps.push(mount(MotionParts, { target, props: { el: el as ImageElement } }))
    flushSync()
    return target
  }

  it('sheen on text sweeps the glyphs line by line and is empty at rest', async () => {
    const { createText } = await import('../../utils/factory')
    const { styleRange } = await import('../../text/runs')
    const base = createText({ x: 0, y: 0, width: 1600, height: 200, text: 'Gold leaf' })
    // two runs: the copy keeps them
    styleRange(base, 0, 4, { fontWeight: 700 })
    const text = { ...base, animation: fx('sheen') }
    const target = await mounted(text)
    const copy = target.querySelector<HTMLElement>('[data-sheen-copy]')!
    expect(copy.getAttribute('aria-hidden')).toBe('true')
    expect(copy.hasAttribute('inert')).toBe(true)
    // no box band crossing the empty box
    expect(target.querySelector('[data-motion-part="sheen"]')).toBeNull()
    const runs = [...copy.querySelectorAll<HTMLElement>('[data-motion-part="sheen-text"]')]
    expect(runs.map((r) => r.textContent)).toEqual(['Gold', ' leaf'])
    for (const r of runs) {
      expect(r.style.getPropertyValue('background-clip')).toBe('text')
      expect(r.style.getPropertyValue('background-size')).toBe('0% 100%')
      expect(r.style.getPropertyValue('box-decoration-break')).toBe('clone')
      expect(r.style.getPropertyValue('-webkit-text-fill-color')).toBe('transparent')
      expect(r.hasAttribute('data-run')).toBe(false)
    }
    expect(copy.querySelector('[data-para-index],[data-link-page],[data-link-url]')).toBeNull()
    // the box's own colour, shadow and stroke are not drawn twice
    const box = runs[0]!.parentElement!
    expect(box.style.getPropertyValue('color')).toBe('transparent')
    expect(box.style.getPropertyValue('text-shadow')).toBe('none')
  })

  it('warped text, shapes and pictures keep the box band', async () => {
    const { createText, createShape } = await import('../../utils/factory')
    const warped = {
      ...createText({ x: 0, y: 0, width: 600, height: 200, text: 'Arc' }),
      warp: { preset: 'textArchUp' },
      animation: fx('sheen'),
    }
    for (const el of [
      warped,
      { ...createShape({ x: 0, y: 0, width: 100, height: 100 }), animation: fx('sheen') },
    ]) {
      const target = await mounted(el)
      expect(target.querySelector('[data-sheen-copy]')).toBeNull()
      expect(target.querySelector('[data-motion-part="sheen"]')).not.toBeNull()
    }
  })
})

it('an effect of one paragraph has its block to play, as By Paragraph has and a slide with a timeline needs', async () => {
  const { createText } = await import('../../utils/factory')
  const { toTimeline } = await import('../../animation/slide-clicks')
  const text = {
    ...createText({ x: 0, y: 0, width: 600, height: 200, text: 'One\nTwo' }),
    animation: { ...fx('fade', 'click'), byParagraph: true },
  }
  const page = { id: 'p', background: '#fff', elements: [text] }
  toTimeline(page)
  const blocks = (await drawn(page.elements)).querySelectorAll('[data-para-index]')
  expect([...blocks].map((b) => b.textContent?.trim())).toEqual(['One', 'Two'])
})

/** the page's markup, as the canvas and every export draw it */
async function drawn(elements: unknown[]) {
  const { createDocument } = await import('../../utils/factory')
  const { renderPageMarkup } = await import('../../export/html/render')
  const doc = createDocument({ width: 800, height: 600, name: 'S' })
  doc.pages[0]!.elements = elements as never
  const tpl = document.createElement('template')
  tpl.innerHTML = renderPageMarkup(doc, 0, () => null)
  return tpl.content
}

describe('hover fill (docs/spec/motion.md, 9.32)', () => {
  const fill = (params: Record<string, string | number>) =>
    [{ ...fx('hover-fill', 'hover'), params }] as ElementAnimation[]

  const own = (n: Element | null) => (n as HTMLElement).style

  it("a hover fill lies under the text and over the text's box colour", async () => {
    const { createText } = await import('../../utils/factory')
    const text = createText({
      id: 'cta',
      text: 'Book',
      color: '#111111',
      backgroundColor: '#ffeeaa',
    })
    text.animations = fill({ color: '#222222' })
    const box = (await drawn([text])).querySelector('[data-el-id="cta"]')!
    // its own stacking context; its box colour drawn by the box, under the fill (z-index -1)
    expect(own(box).isolation).toBe('isolate')
    expect(own(box).backgroundColor).toBe('rgb(255, 238, 170)')
    expect(box.innerHTML).not.toContain('rgb(255, 238, 170)')
    expect(box.querySelector('[data-motion-part="hover-fill"]')).not.toBeNull()
    // the fill's own style (jsdom drops a style holding clip-path: inset(), so read the source)
    const { default: source } = await import('./MotionParts.svelte?raw')
    expect(source).toMatch(
      /data-motion-part="hover-fill"[\s\S]*?style:z-index=\{el\.type === 'text' \? '-1'/,
    )
  })

  it("a group's hover fill lies under its texts", async () => {
    const { createShape, createText } = await import('../../utils/factory')
    const group = {
      id: 'card',
      type: 'group',
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [
        createShape({ id: 'bg', fill: '#ffffff', width: 200, height: 100 }),
        createText({ id: 'label', text: 'Read', color: '#111111' }),
      ],
      animations: fill({ color: '#000000' }),
    }
    const page = await drawn([group])
    expect(own(page.querySelector('[data-el-id="label"]')).zIndex).toBe('1')
    expect(own(page.querySelector('[data-el-id="bg"]')).zIndex).toBe('')
    // a text outside a filled group is not lifted
    const plain = await drawn([createText({ id: 'alone', text: 'x' })])
    expect(own(plain.querySelector('[data-el-id="alone"]')).zIndex).toBe('')
  })

  it('a hover fill takes its opacity', async () => {
    const { hoverFillColour } = await import('../../animation/parts')
    expect(hoverFillColour('#FFFFFF', 0.06)).toBe('#ffffff0f')
    expect(hoverFillColour('rgba(0,0,0,0.5)', 0.5)).toBe('#00000040')
    expect(hoverFillColour('#123456')).toBe('#123456')
  })
})

describe('hover fills follow the rounded shape (docs/spec/motion.md, 9.33)', () => {
  const hover = (color: string) =>
    [
      {
        effect: 'hover-fill',
        trigger: 'hover',
        duration: 220,
        delay: 0,
        order: 0,
        params: { color },
      },
    ] as ElementAnimation[]

  it("a hover fill follows its element's rounded corners and pills", async () => {
    const { hoverFillOutline } = await import('../../animation/parts')
    const { createImage, createShape } = await import('../../utils/factory')
    const pill = createShape({
      id: 'pill',
      shapeId: 'pill',
      fill: '#f1ede4',
      x: 0,
      y: 0,
      width: 440,
      height: 56,
    })
    expect(hoverFillOutline(pill)).toEqual({ radius: '9999px' })
    // circular corners: 12 % of the shorter side, 56 px
    expect(hoverFillOutline({ ...pill, shapeId: 'rounded-rect' })).toEqual({ radius: '6.72px' })
    expect(hoverFillOutline({ ...pill, shapeId: 'circle' })).toEqual({ radius: '50%' })
    expect(hoverFillOutline({ ...pill, shapeId: 'rect' })).toBeNull()
    expect(hoverFillOutline({ ...pill, shapeId: 'ticket' })!.mask).toMatch(
      /^url\("data:image\/svg\+xml,/,
    )
    // a group follows the ground that covers it
    const group = {
      id: 'g',
      type: 'group',
      x: 100,
      y: 100,
      width: 440,
      height: 56,
      rotation: 0,
      opacity: 1,
      children: [pill],
    }
    expect(hoverFillOutline(group as never)).toEqual({ radius: '9999px' })
    // a picture follows its corner radius
    expect(hoverFillOutline({ ...createImage({ id: 'p' }), radius: 24 })).toEqual({
      radius: '24px',
    })
    expect(hoverFillOutline({ ...createImage({ id: 'p' }), radius: 'circle' })).toEqual({
      radius: '50%',
    })
  })

  it('a text on a button has its hover fill drawn by the button, in its shape', async () => {
    const { fillGround, groundFillOf } = await import('../../animation/parts')
    const { createShape, createText } = await import('../../utils/factory')
    const pill = createShape({
      id: 'pill',
      shapeId: 'pill',
      fill: '#f1ede4',
      x: 0,
      y: 0,
      width: 440,
      height: 56,
    })
    const label = createText({
      id: 'cta',
      text: 'Explore the evening',
      x: 0,
      y: 18,
      width: 440,
      height: 20,
    })
    label.animations = hover('#c9d3d6')
    expect(fillGround(label, [pill, label])).toBe(pill)
    expect(groundFillOf(pill, [pill, label])).toBe(label)
    // a ground drawn after it, a card holding more texts, a text with a box colour: its own
    expect(fillGround(label, [label, pill])).toBeNull()
    const other = createText({ id: 'more', text: 'Hours', x: 10, y: 40, width: 100, height: 10 })
    expect(fillGround(label, [pill, label, other])).toBeNull()
    expect(fillGround({ ...label, backgroundColor: '#ffffff' }, [pill, label])).toBeNull()
    // drawn: the button carries the fill for its text, in the pill's shape; the text none
    const page = await drawn([pill, label])
    const part = page.querySelector('[data-el-id="pill"] [data-for="cta"]')
    expect(part?.getAttribute('data-motion-part')).toBe('hover-fill')
    expect(page.querySelector('[data-el-id="cta"] [data-motion-part="hover-fill"]')).toBeNull()
    const { default: source } = await import('./MotionParts.svelte?raw')
    expect(source).toMatch(
      /data-for=\{carried\.id\}[\s\S]*?style:border-radius=\{outline\?\.radius\}[\s\S]*?style:clip-path="inset\(0 100% 0 0\)"/,
    )
  })

  it("the text's hover plays the fill its button draws", async () => {
    const { PLAYER_SOURCE } = await import('../../animation/player')
    expect(PLAYER_SOURCE).toMatch(/root\.querySelectorAll\(\s*["']\[data-for="["']/)
  })
})

describe('underlines stay under the letters (docs/spec/motion.md, 9.32)', () => {
  it("an underline's width above 0.3 is px and never over 0.15 em", async () => {
    const { underlinePx } = await import('../../animation/parts')
    expect(underlinePx(0.06, 20)).toBe(1.2)
    expect(underlinePx(2, 16)).toBe(2)
    expect(underlinePx(1.5, 16)).toBe(1.5)
    expect(underlinePx(0.3, 16)).toBe(2.4)
    expect(underlinePx(8, 16)).toBe(2.4)
    expect(underlinePx(Number.NaN, 10)).toBe(1)
  })
})
