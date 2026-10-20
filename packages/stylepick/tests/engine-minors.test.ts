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
import { applyStyle } from '../src/engine'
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
