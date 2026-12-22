// SPDX-License-Identifier: MIT
// Boxes that run out of their row in the desktop range (docs/spec/auto-layout.md, The desktop
// range): the template validator names a website element that runs past the window or out of
// its row at 1024, 1280 or 1366 px further than at the design width.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Template } from '@gladoffice/artboard/types'
import { rowOverflowLines, rowOverflows } from '../tools/row-overflow'

// read, not imported: the type check runs without the template data
const file = 'templates/website-patchwork-gye-busan-g30082.json'
const patchwork: Template = JSON.parse(readFileSync(join(import.meta.dirname, '..', file), 'utf8'))

const box = (id: string, x: number, width: number, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'shape',
  shapeId: 'rect',
  fill: '#336699',
  x,
  y: 0,
  width,
  height: 300,
  rotation: 0,
  opacity: 1,
  ...extra,
})

const text = (id: string, x: number, width: number, words: string) => ({
  ...box(id, x, width),
  type: 'text',
  text: words,
  fontSize: 16,
  fontFamily: 'Inter',
  fontWeight: 400,
  lineHeight: 1.4,
  color: '#111111',
  align: 'left',
  height: 24,
  layout: { width: 'fixed' },
})

/** a 1440 site: one section padded 80 px holding a row of `children` */
const site = (children: unknown[], category = 'website', band: unknown[] = []) =>
  ({
    id: 'website-test-g1',
    category,
    width: 1440,
    height: 900,
    pages: [
      {
        id: 'home',
        height: 460,
        autoLayout: { direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 } },
        elements: [
          {
            ...box('band', 0, 1440),
            type: 'group',
            height: 460,
            layout: { width: 'fill', height: 'hug' },
            autoLayout: { direction: 'column', gap: 0, padding: { t: 80, r: 80, b: 80, l: 80 } },
            children: [
              {
                ...box('pair', 80, 1280),
                type: 'group',
                layout: { width: 'fill', height: 'hug' },
                autoLayout: { direction: 'row', gap: 40, padding: { t: 0, r: 0, b: 0, l: 0 } },
                children,
              },
              ...band,
            ],
          },
        ],
      },
    ],
  }) as unknown as Template

describe('row overflow', () => {
  it('a row of fixed boxes that fills the design runs past the window below it', () => {
    const t = site([box('card', 80, 700), box('photo', 820, 540)])
    const found = rowOverflows(t)
    expect(found.map((o) => `${o.id}@${o.width}`)).toEqual([
      'photo@1024',
      'photo@1280',
      'photo@1366',
    ])
    expect(rowOverflowLines(t)).toEqual([
      'website-test-g1.json: home/photo (shape) runs 358 px out of pair at 1024 px (auto-layout.md, The desktop range)',
    ])
  })

  it('boxes that fill the row by their design widths fit at every width', () => {
    const fill = (w: number) => ({ layout: { width: 'fill', grow: w, maxWidth: w } })
    expect(
      rowOverflows(site([box('card', 80, 700, fill(700)), box('photo', 820, 540, fill(540))])),
    ).toEqual([])
  })

  it('Patchwork Gye Busan fits its rows below the design width', () => {
    expect(rowOverflowLines(patchwork)).toEqual([])
  })

  it('texts that give way to their longest word keep the row in', () => {
    const t = site([text('a', 80, 620, 'Opening hours'), text('b', 740, 620, 'Visit us soon')])
    expect(rowOverflows(t)).toEqual([])
  })

  it('a bleed the design draws on purpose is not reported', () => {
    // a picture running 60 px off the right edge, kept there below the design width
    const bleed = box('bleed', 1300, 200, {
      layout: { absolute: true, constraints: { h: 'right', v: 'top' } },
    })
    expect(rowOverflows(site([box('card', 80, 600)], 'website', [bleed]))).toEqual([])
    // the same picture held at its left offset runs further off as the window narrows
    const held = { ...bleed, layout: { absolute: true, constraints: { h: 'left', v: 'top' } } }
    expect(rowOverflowLines(site([box('card', 80, 600)], 'website', [held]))).toEqual([
      'website-test-g1.json: home/bleed (shape) runs 416 px past the window at 1024 px (auto-layout.md, The desktop range)',
    ])
  })

  it('only websites are checked', () => {
    expect(
      rowOverflows(site([box('card', 80, 700), box('photo', 820, 540)], 'presentation')),
    ).toEqual([])
  })
})
