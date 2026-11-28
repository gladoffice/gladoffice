// SPDX-License-Identifier: Apache-2.0
// Test fixtures for the template tools (agent/content.test.ts, agent/templates.test.ts):
// presentation, poster and website templates whose pages and elements carry roles, as
// the library's do.
import type { ElementRole, PageRole } from '../roles'
import type { CanvasElement, Page, Template, TextElement } from '../types'
import { createImage, createShape, createText } from '../utils/factory'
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

/** a poster template (a design, 1080 × 1350): eyebrow, title, date, location, body, cta, picture */
export function posterTemplate(id: string, name: string, accent: string): Template {
  return {
    id,
    name,
    category: 'poster',
    tags: ['poster', 'event', name.toLowerCase()],
    width: 1080,
    height: 1350,
    palette: [accent],
    description: `${name} event poster`,
    pageCount: 1,
    pages: [
      {
        id: `p${++next}`,
        background: '#fdf6e3',
        elements: [
          createShape({
            id: `deco-poster-${++next}`,
            x: 0,
            y: 0,
            width: 1080,
            height: 30,
            fill: accent,
          }),
          createImage({
            id: `pic-${++next}`,
            src: 'asset:sample.webp',
            role: 'picture',
            x: 0,
            y: 40,
            width: 1080,
            height: 500,
            naturalAspect: 1.5,
          }),
          text('eyebrow', 'SAMPLE KICKER', { x: 80, y: 580, width: 920, height: 40, fontSize: 28 }),
          text('title', 'Sample poster title', {
            x: 80,
            y: 640,
            width: 920,
            height: 120,
            fontSize: 88,
            fontFamily: 'Fraunces',
            color: accent,
          }),
          text('date', 'Sample date', { x: 80, y: 800, width: 440, height: 50, fontSize: 36 }),
          text('location', 'Sample place', {
            x: 560,
            y: 800,
            width: 440,
            height: 50,
            fontSize: 36,
          }),
          text('body', 'Sample body of the poster.', {
            x: 80,
            y: 880,
            width: 920,
            height: 200,
            fontSize: 32,
            fontFamily: 'Source Sans 3',
            color: '#333333',
          }),
          createShape({
            id: `button-${++next}`,
            x: 70,
            y: 1170,
            width: 420,
            height: 80,
            fill: accent,
          }),
          text('cta', 'Sample button', { x: 80, y: 1180, width: 400, height: 60, fontSize: 30 }),
        ],
      },
    ],
  }
}

/** a website template (1440 × 900, long pages): home, pricing and contact pages with roles */
export function siteTemplate(id: string, name: string, accent: string): Template {
  const nav = () => [
    createShape({ id: `deco-nav-${++next}`, x: 0, y: 0, width: 1440, height: 100, fill: accent }),
    text('brand', 'Sample brand', { x: 80, y: 30, width: 400, height: 40, fontSize: 28 }),
    ...[0, 1, 2].map((i) =>
      text('nav', `Link ${i + 1}`, {
        x: 900 + i * 160,
        y: 35,
        width: 140,
        height: 30,
        fontSize: 20,
      }),
    ),
  ]
  const footer = (height: number) =>
    text('footer', 'Sample footer', {
      x: 80,
      y: height - 100,
      width: 1280,
      height: 40,
      fontSize: 18,
    })
  const long = (role: PageRole, height: number, elements: CanvasElement[]): Page => ({
    ...page(role, elements),
    height,
  })
  return {
    id,
    name,
    category: 'website',
    tags: ['website', name.toLowerCase()],
    width: 1440,
    height: 900,
    palette: [accent],
    description: `${name} website`,
    pageCount: 3,
    pages: [
      long('home', 2000, [
        ...nav(),
        text('title', 'Sample hero title', {
          x: 80,
          y: 200,
          width: 1280,
          height: 120,
          fontSize: 80,
          fontFamily: 'Fraunces',
          color: accent,
        }),
        text('subtitle', 'Sample hero subtitle', {
          x: 80,
          y: 360,
          width: 1280,
          height: 60,
          fontSize: 36,
        }),
        text('cta', 'Sample button', { x: 80, y: 460, width: 300, height: 60, fontSize: 24 }),
        ...[0, 1, 2].flatMap((i) => [
          text('heading', `Sample feature ${i + 1}`, {
            x: 80 + i * 440,
            y: 700,
            width: 400,
            height: 50,
            fontSize: 32,
          }),
          text('body', `Sample feature text ${i + 1}`, {
            x: 80 + i * 440,
            y: 780,
            width: 400,
            height: 150,
            fontSize: 22,
            fontFamily: 'Source Sans 3',
          }),
        ]),
        footer(2000),
      ]),
      long('services', 1800, [
        ...nav(),
        text('title', 'Sample pricing title', {
          x: 80,
          y: 200,
          width: 1280,
          height: 100,
          fontSize: 64,
        }),
        ...[0, 1, 2].flatMap((i) => [
          text('heading', `Plan ${i + 1}`, {
            x: 80 + i * 440,
            y: 400,
            width: 400,
            height: 50,
            fontSize: 32,
          }),
          text('price', `$${i + 1}0`, {
            x: 80 + i * 440,
            y: 470,
            width: 400,
            height: 80,
            fontSize: 56,
          }),
          text('body', `Sample plan text ${i + 1}`, {
            x: 80 + i * 440,
            y: 580,
            width: 400,
            height: 150,
            fontSize: 22,
          }),
        ]),
        footer(1800),
      ]),
      long('contact', 1600, [
        ...nav(),
        text('title', 'Sample contact title', {
          x: 80,
          y: 200,
          width: 1280,
          height: 100,
          fontSize: 64,
        }),
        text('body', 'Sample contact text', {
          x: 80,
          y: 340,
          width: 1280,
          height: 120,
          fontSize: 24,
        }),
        text('contact', 'hello@sample.example', {
          x: 80,
          y: 500,
          width: 1280,
          height: 50,
          fontSize: 28,
        }),
        footer(1600),
      ]),
    ],
  }
}
