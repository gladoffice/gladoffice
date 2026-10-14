// SPDX-License-Identifier: Apache-2.0
// Test fixtures for the template tools (agent/content.test.ts, agent/templates.test.ts):
// presentation templates whose pages and elements carry roles, as the library's do.
import type { ElementRole, PageRole } from '../roles'
import type { CanvasElement, Page, Template, TextElement } from '../types'
import { createShape, createText } from '../utils/factory'
import type { LineMeasurer } from '../keep/fit'

export const W = 1920
export const H = 1080

/** every character is half its font size wide; words never break */
export const halfEmMeasurer: LineMeasurer = {
  lines(runs, maxWidth) {
    let lines = 1
    let x = 0
    for (const r of runs) {
      const size = Number(/([\d.]+)px/.exec(r.font)![1])
      for (const word of r.text.split(/(?<= )/)) {
        const w = word.length * size * 0.5
        if (x + w > maxWidth + 0.01 && x > 0) {
          lines++
          x = 0
        }
        x += w
      }
    }
    return lines
  },
}

let next = 0
const text = (role: ElementRole, value: string, extra: Partial<TextElement>) =>
  createText({ id: `t${++next}`, text: value, role, ...extra })
const page = (role: PageRole, elements: CanvasElement[]): Page => ({
  id: `p${++next}`,
  background: '#ffffff',
  role,
  elements,
})

/** a presentation template: title, content, stats and closing pages with roles */
export function rolesTemplate(id: string, name: string, accent: string): Template {
  const deco = (tag: string) =>
    createShape({ id: `deco-${tag}-${++next}`, x: 0, y: 0, width: W, height: 40, fill: accent })
  return {
    id,
    name,
    category: 'presentation',
    tags: ['presentation', 'pitch', name.toLowerCase()],
    width: W,
    height: H,
    palette: [accent],
    description: `${name} pitch deck`,
    pageCount: 4,
    pages: [
      page('title', [
        deco('title'),
        text('title', 'Sample deck title', {
          x: 160,
          y: 300,
          width: 1600,
          height: 120,
          fontSize: 96,
          fontFamily: 'Fraunces',
          color: accent,
        }),
        text('subtitle', 'Sample subtitle', {
          x: 160,
          y: 460,
          width: 1600,
          height: 60,
          fontSize: 40,
        }),
      ]),
      page('content', [
        deco('content'),
        text('title', 'Sample content title', {
          x: 120,
          y: 80,
          width: 1680,
          height: 100,
          fontSize: 72,
        }),
        text('body', 'Sample body text that explains the sample.', {
          x: 120,
          y: 240,
          width: 1680,
          height: 600,
          fontSize: 40,
          autoHeight: false,
        }),
      ]),
      page('stats', [
        deco('stats'),
        text('title', 'Sample stats title', {
          x: 120,
          y: 80,
          width: 1680,
          height: 100,
          fontSize: 72,
        }),
        ...[0, 1, 2].flatMap((i) => [
          text('stat', `${i + 1}0%`, {
            x: 120 + i * 580,
            y: 400,
            width: 500,
            height: 140,
            fontSize: 120,
          }),
          text('stat-label', `Sample label ${i + 1}`, {
            x: 120 + i * 580,
            y: 580,
            width: 500,
            height: 60,
            fontSize: 32,
          }),
        ]),
      ]),
      page('closing', [
        deco('closing'),
        text('title', 'Thank you', { x: 160, y: 400, width: 1600, height: 120, fontSize: 96 }),
        text('body', 'Sample contact line', {
          x: 160,
          y: 560,
          width: 1600,
          height: 60,
          fontSize: 36,
        }),
      ]),
    ],
  }
}

/** a page's texts, depth first */
export function textsOf(p: Page): TextElement[] {
  const out: TextElement[] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') out.push(el)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(p.elements)
  return out
}
