// SPDX-License-Identifier: MIT
// Fill shares (docs/spec/template-semantics.md): a fill left at grow 1 beside a sibling whose
// grow is a design width (10 or more) gets a sliver of the row, at the design width or a breakpoint.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { effectiveElement, type Width } from '@gladoffice/artboard/layout/breakpoints'
import type { CanvasElement, Page, Template } from '@gladoffice/artboard/types'

const DIR = fileURLToPath(new URL('../templates', import.meta.url))

/** a grow this large is a design width, not a ratio */
const WIDTH_GROW = 10

/** `page/row: fill` for each fill left at grow 1 beside a sibling fill's design-width grow */
function ungrown(pages: Page[]): string[] {
  const out = new Set<string>()
  for (const bp of ['desktop', 'tablet', 'phone'] as Width[])
    for (const page of pages) {
      const walk = (els: CanvasElement[]) => {
        for (const el of els.map((e) => effectiveElement(e, bp))) {
          if (el.type !== 'group' || el.hidden) continue
          if (el.autoLayout?.direction === 'row') {
            const fills = el.children
              .map((c) => effectiveElement(c, bp))
              .filter((c) => !c.hidden && c.layout?.width === 'fill' && !c.layout.absolute)
            if (fills.some((c) => (c.layout?.grow ?? 1) >= WIDTH_GROW))
              for (const c of fills)
                if (c.layout?.grow === undefined) out.add(`${page.id}/${el.id}: ${c.id}`)
          }
          walk(el.children)
        }
      }
      walk(page.elements)
    }
  return [...out]
}

const fill = (id: string, width: number, grow?: number, responsive?: unknown) => ({
  id,
  type: 'shape',
  shapeId: 'rect',
  x: 0,
  y: 0,
  width,
  height: 100,
  rotation: 0,
  opacity: 1,
  layout: { width: 'fill', maxWidth: width, ...(grow ? { grow } : {}) },
  ...(responsive ? { responsive } : {}),
})
const row = (children: unknown[]) =>
  [
    {
      id: 'home',
      background: '#ffffff',
      elements: [
        {
          ...fill('row', 1224),
          type: 'group',
          autoLayout: {
            direction: 'row',
            gap: 64,
            padding: { t: 0, r: 0, b: 0, l: 0 },
            align: 'center',
            justify: 'start',
          },
          children,
        },
      ],
    },
  ] as unknown as Page[]

describe('fill shares in website rows', () => {
  it("a fill at grow 1 beside a sibling's design-width grow is named", () => {
    expect(ungrown(row([fill('card', 590), fill('picture', 470, 470)]))).toEqual(['home/row: card'])
    expect(ungrown(row([fill('card', 590, 590), fill('picture', 470, 470)]))).toEqual([])
    expect(ungrown(row([fill('card', 590), fill('picture', 470)]))).toEqual([])
    // a ratio between fills is the design's choice
    expect(ungrown(row([fill('card', 590, 1.5), fill('picture', 470)]))).toEqual([])
    // a breakpoint that sets the grow counts there
    expect(
      ungrown(
        row([
          fill('card', 590),
          fill('picture', 470, undefined, { tablet: { layout: { grow: 470 } } }),
        ]),
      ),
    ).toEqual(['home/row: card'])
  })

  it('no website row leaves a fill at grow 1 beside a design-width grow', () => {
    const found: string[] = []
    for (const f of readdirSync(DIR).filter(
      (n) => n.startsWith('website-') && n.endsWith('.json'),
    )) {
      const t = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Template
      for (const line of ungrown(t.pages)) found.push(`${t.id} ${line}`)
    }
    expect(found).toEqual([])
  }, 120_000)
})
