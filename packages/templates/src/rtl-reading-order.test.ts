// SPDX-License-Identifier: MIT
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fixText, isRtlTemplate } from '../tools/rtl-reading-order.mjs'

const DIR = join(__dirname, '../templates')

const text = (id: string, t: string, role: string, extra: object = {}) => ({
  id,
  type: 'text',
  x: 0,
  y: 0,
  width: 100,
  height: 20,
  rotation: 0,
  opacity: 1,
  text: t,
  role,
  ...extra,
})
const row = (children: object[], extra: object = {}) => ({
  id: 'row',
  type: 'group',
  x: 0,
  y: 0,
  width: 1440,
  height: 40,
  rotation: 0,
  opacity: 1,
  autoLayout: {
    direction: 'row',
    gap: 0,
    padding: { t: 0, r: 0, b: 0, l: 0 },
    align: 'start',
    justify: 'start',
  },
  children,
  ...extra,
})
const template = (els: object[]) => ({
  id: 'website-x',
  width: 1440,
  height: 900,
  pages: [
    { id: 'home', elements: els },
    { id: 'about', elements: [] },
    { id: 'contact', elements: [] },
  ],
})
const ground = {
  id: 'ground',
  type: 'shape',
  x: 0,
  y: 0,
  width: 1440,
  height: 40,
  rotation: 0,
  opacity: 1,
  layout: { absolute: true },
}
const ids = (t: string) =>
  (JSON.parse(t).pages[0].elements[0].children as { id: string }[]).map((c) => c.id)

describe('reading order of right-to-left templates', () => {
  it('a hand-reversed row is turned into reading order, absolute children kept in place', () => {
    const nav = (id: string, page: string, t: string, extra: object = {}) =>
      text(id, t, 'nav', { link: { page }, ...extra })
    const src = JSON.stringify(
      template([
        row(
          [
            ground,
            nav('c', 'contact', 'تواصل'),
            nav('b', 'about', 'عنا', { layout: { margin: { t: 0, r: 40, b: 0, l: 0 } } }),
            nav('a', 'home', 'الرئيسية'),
          ],
          {
            autoLayout: {
              direction: 'row',
              gap: 0,
              padding: { t: 0, r: 60, b: 0, l: 10 },
              align: 'start',
              justify: 'start',
            },
          },
        ),
      ]),
      null,
      2,
    )
    const { text: out, changes } = fixText(src)
    expect(ids(out)).toEqual(['ground', 'a', 'b', 'c'])
    expect(changes).toHaveLength(1)
    // the spacing as drawn, mirrored: side margins and the row's side padding change sides
    const fixed = JSON.parse(out).pages[0].elements[0]
    expect(fixed.children.find((c: { id: string }) => c.id === 'b').layout.margin).toEqual({
      t: 0,
      r: 0,
      b: 0,
      l: 40,
    })
    expect(fixed.autoLayout.padding).toEqual({ t: 0, r: 10, b: 0, l: 60 })
    // done once: the fixed row reads in order
    expect(fixText(out).changes).toEqual([])
  })

  it('a row whose children overlap by design stays as it is', () => {
    const body = text('body', 'نص طويل', 'body', {
      layout: { margin: { t: 0, r: 0, b: 0, l: -200 } },
    })
    const src = JSON.stringify(template([row([body, text('head', 'عنوان', 'heading')])]), null, 2)
    expect(fixText(src).changes).toEqual([])
  })

  it("a breakpoint's own order keeps its sequence", () => {
    // the phone already shows the heading first (its own order); the desktop row is reversed
    const body = text('body', 'نص طويل', 'body', { responsive: { phone: { order: 1 } } })
    const head = text('head', 'عنوان', 'heading', { responsive: { phone: { order: 0 } } })
    const src = JSON.stringify(template([row([body, head])]), null, 2)
    const { text: out } = fixText(src)
    const kids = JSON.parse(out).pages[0].elements[0].children
    expect(kids.map((c: { id: string }) => c.id)).toEqual(['head', 'body'])
    expect(
      kids.map((c: { responsive: { phone: { order: number } } }) => c.responsive.phone.order),
    ).toEqual([0, 1])
  })

  it('right-to-left rows are stored in reading order', () => {
    const bad: string[] = []
    let n = 0
    for (const f of readdirSync(DIR)) {
      if (!/^(website|mobile-app)-.*\.json$/.test(f)) continue
      const src = readFileSync(join(DIR, f), 'utf8')
      // Hebrew or Arabic letters first: the language detector is slow
      if (!/[\u0590-\u08ff]/.test(src)) continue
      if (!isRtlTemplate(JSON.parse(src))) continue
      n++
      for (const c of fixText(src).changes)
        bad.push(`${f} p${c.page + 1} ${c.id} ${c.bp}: ${c.signals}`)
    }
    expect(n).toBeGreaterThan(100)
    expect(bad).toEqual([])
  }, 120_000)
})
