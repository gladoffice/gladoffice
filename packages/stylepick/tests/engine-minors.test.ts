// SPDX-License-Identifier: Apache-2.0
// Minor findings of the step-3 final review (reviews/claude/stylepick-step3-final-review.md 7, 8, 10).
import type {
  ArtboardDocument,
  CanvasElement,
  ImageElement,
  LineElement,
  Page,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { applyStyle } from '../src/engine/apply'
import { writeMotion } from '../src/engine/motion'
import { resolveStyle } from '../src/engine/resolve'
import { rolesOf } from '../src/engine/scheme'
import type { WriteCtx } from '../src/engine/text'
import { checkOrnaments } from '../tools/lib/item-checks'

const box = { x: 0, y: 0, width: 100, height: 10, rotation: 0, opacity: 1 }

describe('engine minors', () => {
  it('never shares objects with the item data', () => {
    const style = resolveStyle('bauhaus', { lines: 'real-darning', photos: 'bi-level' })
    const line = {
      id: 'l',
      type: 'line',
      deco: 'divider',
      ...box,
      stroke: '#000',
      strokeWidth: 1,
      strokeStyle: 'solid',
      startCap: 'none',
      endCap: 'none',
    } as LineElement
    const pic = {
      id: 'i',
      type: 'image',
      role: 'picture',
      ...box,
      src: 'x',
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
      radius: 0,
      flipH: false,
      flipV: false,
      filters: {
        brightness: 100,
        contrast: 100,
        saturate: 100,
        blur: 0,
        grayscale: 0,
        sepia: 0,
        hueRotate: 0,
      },
    } as ImageElement
    const doc = {
      schema: 3,
      id: 'd',
      name: 'd',
      width: 1000,
      height: 600,
      pages: [{ id: 'p', background: '#fff', elements: [line, pic] }],
      createdAt: 0,
      updatedAt: 0,
    } as ArtboardDocument
    const out = applyStyle(doc, style, { photoColour: true }).doc
    const find = (id: string) => out.pages[0]!.elements.find((e) => e.id === id)
    const [l, i] = [find('l') as LineElement, find('i') as ImageElement]
    expect(l.strokeParams).not.toBe(style.values.lines.strokeParams)
    expect(i.recolor).toEqual({ kind: 'biLevel', threshold: 50 })
    expect(i.recolor).not.toBe(style.values.photos.recolor)
  })

  it('leaves the motion of a hand-set ornament or texture alone', () => {
    const anim = { effect: 'fade', duration: 1, delay: 0, trigger: 'click', order: 4 }
    const els = [
      {
        id: 'o',
        type: 'shape',
        deco: 'ornament',
        ornamentKind: 'sticker',
        custom: ['fill'],
        animation: anim,
        ...box,
      },
      { id: 't', type: 'shape', deco: 'texture', custom: ['fillImage'], animation: anim, ...box },
    ] as unknown as CanvasElement[]
    const style = resolveStyle('bauhaus', { motion: 'spring-pop' })
    const page = { id: 'p', background: '#fff', elements: els } as Page
    const ctx: WriteCtx = {
      roles: rolesOf(style.values.colour, 'light'),
      style,
      page,
      skip: (e, p) => !!e.custom?.includes(p),
      lineScale: 1,
    }
    writeMotion(page, ctx)
    expect(page.elements.map((e) => e.animation)).toEqual([anim, anim])
  })

  it('measures the corner slack on the width and rejects an empty corner', () => {
    const messages = (svg: string) => {
      const out: string[] = []
      checkOrnaments({ pieces: { corner: { svg, aspect: 1 } } }, (m) => out.push(m))
      return out
    }
    // centre 4 % right of the middle on a box whose origin is not 0: within 5 % of the width
    const offset =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100"><path d="M2 -40V-10" stroke="var(--role-primary)"/></svg>'
    expect(messages(offset)).toEqual([])
    const empty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"></svg>'
    expect(messages(empty).join()).toMatch(/corner/)
  })
})

describe('full-bleed pictures and edge ornaments', () => {
  const style = resolveStyle('bauhaus', { shapes: 'blob', photos: 'muted' })
  const pic = (id: string, w: number, h: number): ImageElement =>
    ({
      id,
      type: 'image',
      role: 'picture',
      x: 0,
      y: 0,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      src: 'x',
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
      radius: 12,
      mask: 'heart',
      flipH: false,
      flipV: false,
      borderColor: '#000',
      borderWidth: 2,
      filters: {
        brightness: 100,
        contrast: 100,
        saturate: 100,
        blur: 0,
        grayscale: 0,
        sepia: 0,
        hueRotate: 0,
      },
    }) as ImageElement
  const doc = (els: CanvasElement[]) =>
    ({
      schema: 3,
      id: 'd',
      name: 'd',
      width: 1000,
      height: 600,
      pages: [{ id: 'p', background: '#fff', elements: els }],
      createdAt: 0,
      updatedAt: 0,
    }) as ArtboardDocument

  it('give a picture covering 80 % of the page no frame, only the photo treatment', () => {
    const out = applyStyle(doc([pic('bg', 1000, 500), pic('small', 300, 200)]), style, {
      photoColour: true,
    }).doc
    const find = (id: string) => out.pages[0]!.elements.find((e) => e.id === id) as ImageElement
    const bg = find('bg')
    expect([
      bg.radius,
      'mask' in bg,
      'borderColor' in bg,
      'borderWidth' in bg,
      'shadow' in bg,
      'glow' in bg,
    ]).toEqual([0, false, false, false, false, false])
    expect(bg.filters.saturate).not.toBe(100)
    expect(find('small').mask).toBe('blob-1')
  })

  it('repeat an edge piece with <use>, never a <pattern>', async () => {
    const { swapOrnament } = await import('../src/engine/ornaments')
    const piece = {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 10"><path d="M0 5H120" stroke="var(--role-primary)"/></svg>',
      aspect: 12,
    }
    const s = { ...style, values: { ...style.values, ornaments: { pieces: { edge: piece } } } }
    const page = { id: 'p', background: '#fff', elements: [] } as unknown as Page
    const ctx: WriteCtx = {
      roles: rolesOf(s.values.colour, 'light'),
      style: s,
      page,
      skip: () => false,
      lineScale: 1,
    }
    const el = {
      id: 'e',
      type: 'shape',
      deco: 'ornament',
      ornamentKind: 'edge',
      x: 0,
      y: 0,
      width: 500,
      height: 20,
      rotation: 0,
      opacity: 1,
    } as unknown as CanvasElement
    const svg = decodeURIComponent(
      (swapOrnament(el, doc([]), ctx) as ImageElement).src.split(',')[1]!,
    )
    expect(svg).not.toContain('<pattern')
    expect(svg.match(/<use href="#edge"/g)).toHaveLength(3)
  })
})
