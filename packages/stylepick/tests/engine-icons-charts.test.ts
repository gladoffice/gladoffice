// SPDX-License-Identifier: Apache-2.0
import {
  LUCIDE_STROKE,
  type ChartElement,
  type ImageElement,
  type Page,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { contrast } from '../src/core/color'
import { resolveStyle, type ResolvedStyle } from '../src/engine/resolve'
import { writeChart } from '../src/engine/charts'
import { writeIcon } from '../src/engine/icons'
import { rolesOf } from '../src/engine/scheme'
import type { WriteCtx } from '../src/engine/text'
import type { ChartValues, IconValues } from '../src/items/types'

const base = resolveStyle('bauhaus')
const roles = rolesOf(base.values.colour, 'light')
const withIcons = (icons: IconValues): ResolvedStyle => ({
  ...base,
  values: { ...base.values, icons },
})
const withCharts = (charts: Partial<ChartValues>): ResolvedStyle => ({
  ...base,
  values: { ...base.values, charts: { ...base.values.charts, ...charts } },
})
const ctx = (s: ResolvedStyle): WriteCtx => ({
  roles,
  style: s,
  page: { id: 'p', background: '#fff', elements: [] } as unknown as Page,
  skip: (el, p) => !!el.custom?.includes(p),
  lineScale: 1,
})
const icon = (name: string, library?: 'lucide' | 'phosphor', more = {}): ImageElement =>
  ({
    id: 'ic',
    type: 'image',
    role: 'icon',
    x: 0,
    y: 0,
    width: 24,
    height: 24,
    rotation: 0,
    opacity: 1,
    src: 'data:image/svg+xml,…',
    generated: {
      kind: 'icon',
      name,
      markup: '<path/>',
      color: '#000000',
      strokeWidth: 2,
      ...(library ? { library } : {}),
    },
    ...more,
  }) as unknown as ImageElement
const gen = (el: ImageElement) =>
  el.generated as Extract<ImageElement['generated'], { kind: 'icon' }>

describe('icons', () => {
  it('take library, weight, colour and Lucide stroke', () => {
    const el = icon('house')
    expect(
      writeIcon(el, ctx(withIcons({ library: 'lucide', weight: 'bold', role: 'primary' }))),
    ).toBe(true)
    expect(gen(el)).toMatchObject({
      library: 'lucide',
      weight: 'bold',
      color: roles.primary,
      strokeWidth: LUCIDE_STROKE.bold,
    })
    expect('accent' in gen(el)).toBe(false)
    expect(
      writeIcon(el, ctx(withIcons({ library: 'lucide', weight: 'bold', role: 'primary' }))),
    ).toBe(false)
  })

  it('map names through the canonical pair and keep unmatched ones', () => {
    const el = icon('search')
    writeIcon(
      el,
      ctx(
        withIcons({ library: 'phosphor', weight: 'duotone', role: 'text', accentRole: 'accent' }),
      ),
    )
    expect(gen(el)).toMatchObject({
      library: 'phosphor',
      name: 'magnifying-glass',
      accent: roles.accent,
    })
    writeIcon(el, ctx(withIcons({ library: 'lucide', weight: 'regular', role: 'text' })))
    expect(gen(el)).toMatchObject({ library: 'lucide', name: 'search' })
    const odd = icon('no-such-icon')
    writeIcon(odd, ctx(withIcons({ library: 'phosphor', weight: 'fill', role: 'text' })))
    expect(gen(odd)).toMatchObject({ name: 'no-such-icon', weight: 'fill' })
    expect(gen(odd).library ?? 'lucide').toBe('lucide')
  })

  it('read names as the editor stores them: PascalCase, aliases, spaces', () => {
    const toPhosphor = withIcons({ library: 'phosphor', weight: 'regular', role: 'text' })
    for (const [stored, expected] of [
      ['ShoppingBag', 'shopping-bag'],
      ['Search', 'magnifying-glass'],
      ['shopping bag', 'shopping-bag'],
    ] as const) {
      const el = icon(stored)
      writeIcon(el, ctx(toPhosphor))
      expect(gen(el)).toMatchObject({ library: 'phosphor', name: expected })
    }
  })

  it('leave a hand-set icon alone', () => {
    const el = icon('house', undefined, { custom: ['generated'] })
    const before = structuredClone(el)
    expect(
      writeIcon(el, ctx(withIcons({ library: 'phosphor', weight: 'bold', role: 'primary' }))),
    ).toBe(false)
    expect(el).toEqual(before)
  })
})

const chart = (type: string, series: unknown[], more = {}): ChartElement =>
  ({
    id: 'c',
    type: 'chart',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    rotation: 0,
    opacity: 1,
    chart: {
      type,
      categories: ['a', 'b', 'c'],
      series,
      legend: 'bottom',
      title: 'T',
      palette: 'warm',
      ...more,
    },
  }) as ChartElement

describe('charts', () => {
  // docs/spec/stylepick.md 4.2, Chart style: the styles of 2026-12-30; older ones are not yet held to it
  it.each([
    'silent-film',
    'inflatable-3d',
    'embroidered-frieze',
    'pencil-test',
    'knolling',
    'gyotaku',
    'microscopy',
    'ink-in-water',
  ])('every series colour of %s reaches 3:1 on its light and dark page', (id) => {
    const { charts, colour } = resolveStyle(id).values
    const pale = (['light', 'dark'] as const).flatMap((set) =>
      charts.seriesRoles
        .filter((role) => contrast(colour[set][role], colour[set].ground) < 3)
        .map((role) => `${set} ${role} ${colour[set][role]}`),
    )
    expect(pale).toEqual([])
  })

  const values = {
    seriesRoles: ['primary', 'accent'] as ChartValues['seriesRoles'],
    gridlines: true,
    gridRole: 'line' as const,
    fontRole: 'muted' as const,
  }

  it('cycle series colours and recolour own point colours', () => {
    const c = chart('column', [
      { name: 'x', values: [1, 2, 3], color: '#000', pointColors: [null, '#111', null] },
      { name: 'y', values: [1, 2, 3] },
      { name: 'z', values: [1, 2, 3] },
    ])
    writeChart(c, ctx(withCharts(values)))
    const s = c.chart.series
    expect(s.map((x) => x.color)).toEqual([roles.primary, roles.accent, roles.primary])
    expect(s[0]!.pointColors).toEqual([null, roles.accent, null])
    expect([c.chart.gridColor, c.chart.fontFamily, c.chart.color]).toEqual([
      roles.line,
      base.values.fonts.body.family,
      roles.muted,
    ])
    expect([c.chart.title, c.chart.palette, c.chart.categories]).toEqual([
      'T',
      'warm',
      ['a', 'b', 'c'],
    ])
  })

  it('colour every pie wedge and drop the grid colour without gridlines', () => {
    const c = chart('pie', [{ name: 'x', values: [1, 2, 3] }], {
      gridColor: '#ccc',
      background: '#ffffff',
    })
    writeChart(c, ctx(withCharts({ ...values, gridlines: false, lineWidth: 4, marker: 'diamond' })))
    expect(c.chart.series[0]!.pointColors).toEqual([roles.primary, roles.accent, roles.primary])
    expect([
      'gridColor' in c.chart,
      c.chart.gridlines,
      c.chart.lineWidth,
      c.chart.marker,
      c.chart.background,
    ]).toEqual([false, false, 4, 'diamond', roles.surface])
  })

  it('leave a chart the user styled', () => {
    const c = { ...chart('pie', [{ name: 'x', values: [1] }]), custom: ['chart'] }
    const before = structuredClone(c)
    writeChart(c, ctx(withCharts(values)))
    expect(c).toEqual(before)
  })
})
