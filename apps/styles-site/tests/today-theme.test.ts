// SPDX-License-Identifier: Apache-2.0
// The theme of a template for today's style (docs/spec/styles-site.md, Today's style).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrast } from '../../../packages/stylepick/src/core/color'
import { TEMPLATES } from '../src/lib/paths.mjs'
import {
  ROUND,
  nearestShape,
  todayTheme,
  type Features,
  type TemplateJson,
} from '../src/lib/today-theme'
import type { Design } from '../src/lib/types'

const DESIGN: Design = {
  light: {},
  dark: {},
  lead: 'light',
  display: { family: 'Fallback Display', weight: 800 },
  body: { family: 'Fallback Body', weight: 400 },
  radius: 10,
  outlined: false,
  shadow: false,
  line: { px: 3 },
}
const HOSTED = new Set(['Tektur', 'IBM Plex Sans', 'Fallback Display', 'Fallback Body'])
const hosted = (f: string) => HOSTED.has(f)

const text = (role: string, family: string, weight: number, chars: number) => ({
  type: 'text',
  role,
  fontFamily: family,
  fontWeight: weight,
  text: 'x'.repeat(chars),
  color: '#1a1a1a',
})
/** a small page: a ground, cards, a divider and a pill button */
function template(over: Partial<Record<string, unknown>> = {}): TemplateJson {
  return {
    id: 'website-test',
    name: 'Test',
    category: 'website',
    width: 1440,
    height: 900,
    styles: ['swiss'],
    pages: [
      {
        id: 'home',
        background: '#f6f1e7',
        elements: [
          {
            type: 'shape',
            deco: 'ground',
            shapeId: 'rect',
            width: 1440,
            height: 900,
            fill: '#f6f1e7',
          },
          text('title', 'Tektur', 600, 40),
          text('heading', 'Tektur', 500, 30),
          text('body', 'IBM Plex Sans', 400, 400),
          { type: 'line', strokeWidth: 2, stroke: '#1a1a1a' },
          { type: 'line', strokeWidth: 2, stroke: '#1a1a1a' },
          ...[0, 1, 2].map(() => ({
            type: 'shape',
            deco: 'card',
            shapeId: 'rounded-rect',
            width: 300,
            height: 100,
            fill: '#ffffff',
            strokeWidth: 0,
          })),
          {
            type: 'group',
            link: { page: 'home' },
            children: [
              {
                type: 'shape',
                deco: 'card',
                shapeId: 'pill',
                width: 200,
                height: 52,
                fill: '#c8102e',
              },
              text('cta', 'IBM Plex Sans', 600, 10),
            ],
          },
          ...((over.extra as unknown[]) ?? []),
        ].map((el, i) => ({
          id: `e${i}`,
          x: 0,
          y: i * 100,
          width: 300,
          height: 40,
          rotation: 0,
          opacity: 1,
          ...(el as object),
        })),
      },
    ],
  } as unknown as TemplateJson
}

describe('the theme of a template', () => {
  it('the theme of a template takes its own colours, fonts, lines and radii', () => {
    const t = todayTheme(template(), DESIGN, hosted)
    expect(t.display).toEqual({ family: 'Tektur', weight: 600 })
    expect(t.body).toEqual({ family: 'IBM Plex Sans', weight: 400 })
    expect(t.line).toBe(2)
    // rounded-rect: 12 % of the shorter side
    expect(t.radius).toBe(12)
    expect(t.control).toBe(ROUND)
    expect(t.light.ground).toBe('#f6f1e7')
    // a family the font site lacks falls back to the style's face
    const odd = template()
    for (const el of odd.pages[0]!.elements!)
      if (el.role === 'title') el.fontFamily = 'Nowhere Sans'
    for (const el of odd.pages[0]!.elements!)
      if (el.role === 'heading') el.fontFamily = 'Nowhere Sans'
    expect(todayTheme(odd, DESIGN, hosted).display).toEqual(DESIGN.display)
  })

  it('a real website template gets a full theme', () => {
    const t = JSON.parse(
      readFileSync(
        join(TEMPLATES, 'templates', 'website-nearfield-asteroid-day-g33621.json'),
        'utf8',
      ),
    ) as TemplateJson
    const theme = todayTheme(t, DESIGN, hosted)
    expect(theme.display.family).toBe('Tektur')
    expect(theme.body.family).toBe('IBM Plex Sans')
    expect(theme.shape).toBe('sharp')
    expect(theme.radius).toBe(0)
    expect(Object.keys(theme.dark).sort()).toEqual(
      ['accent', 'accent2', 'ground', 'line', 'muted', 'primary', 'surface', 'text'].sort(),
    )
  })

  it('the theme maps to the nearest shape language', () => {
    const base: Features = {
      border: 0,
      shadow: 'none',
      drawn: false,
      stitched: false,
      glassy: false,
    }
    expect(nearestShape({ ...base, card: 0, control: 0, border: 1 })).toBe('sharp')
    expect(nearestShape({ ...base, card: 14, control: 12, shadow: 'soft' })).toBe('soft')
    expect(nearestShape({ ...base, card: 20, control: ROUND, shadow: 'soft' })).toBe('pill')
    expect(nearestShape({ ...base, card: 6, control: 6, border: 3 })).toBe('ink')
    expect(nearestShape({ ...base, card: 0, control: 2, border: 3, shadow: 'hard' })).toBe('brutal')
    expect(nearestShape({ ...base, drawn: true })).toBe('sketchy')
    expect(nearestShape({ ...base, stitched: true })).toBe('paper')
    expect(nearestShape({ ...base, glassy: true })).toBe('glass')
    expect(nearestShape(base, ['Press Start 2P'])).toBe('pixel')
    // drawn rules make a template sketchy
    const drawn = template({
      extra: [0, 1, 2, 3].map(() => ({
        type: 'line',
        deco: 'divider',
        strokeWidth: 2,
        strokeKind: 'hand-drawn',
      })),
    })
    expect(todayTheme(drawn, DESIGN, hosted).shape).toBe('sketchy')
  })

  it("the theme's text colours meet contrast in both schemes", () => {
    const pale = template()
    for (const el of pale.pages[0]!.elements!)
      if (el.type === 'text') (el as { color: string }).color = '#d8d8d8'
    for (const t of [template(), pale]) {
      const theme = todayTheme(t, DESIGN, hosted)
      for (const set of [theme.light, theme.dark]) {
        for (const role of ['text', 'muted'])
          expect(contrast(set[role]!, set.ground!), role).toBeGreaterThanOrEqual(4.5)
        expect(contrast(set.primary!, set.ground!)).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('the overrides file corrects a derived theme', () => {
    const t = todayTheme(template(), DESIGN, hosted, {
      shape: 'brutal',
      display: 'Fallback Display 900',
      radius: 0,
      control: 4,
      line: 3,
    })
    expect(t.shape).toBe('brutal')
    expect(t.display).toEqual({ family: 'Fallback Display', weight: 900 })
    expect([t.radius, t.control, t.line]).toEqual([0, 4, 3])
    expect(
      JSON.parse(readFileSync(join(__dirname, '..', 'today-overrides.json'), 'utf8')),
    ).toBeTypeOf('object')
  })
})
