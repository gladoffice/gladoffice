// SPDX-License-Identifier: MIT
// Auto layout, sizing and breakpoints in templates and documents (docs/spec/auto-layout.md,
// Template validator).
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'

const cat = loadCatalog()

const shape = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  role: 'picture',
  type: 'image',
  src: '',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
  ...extra,
})
const autoLayout = { direction: 'row', gap: 24, padding: { t: 0, r: 0, b: 0, l: 0 }, align: 'start', justify: 'start' }
const doc = (kind: string, elements: unknown[], page: Record<string, unknown> = {}) => ({
  schema: 3,
  name: 'Doc',
  width: 1440,
  height: 900,
  kind,
  pages: [{ id: 'p1', background: '#ffffff', elements, ...page }],
})
const errors = (d: unknown) => validateDocument(d, cat).errors.join('\n')

describe('auto layout in the validator', () => {
  it('accepts auto layout, sizing and website breakpoints', () => {
    const g = {
      ...shape('g', { type: 'group', role: undefined, src: undefined, children: [shape('a', { layout: { width: 'fill', grow: 2 } })] }),
      autoLayout,
      responsive: { phone: { autoLayout: { direction: 'column' }, hidden: false } },
    }
    expect(errors(doc('site', [g], { autoLayout: { ...autoLayout, direction: 'column' } }))).not.toMatch(/autoLayout|layout\.|responsive/)
  })

  it('flags invalid auto layout and auto layout on a non-group', () => {
    expect(errors(doc('site', [shape('a', { autoLayout })]))).toMatch(/autoLayout only on groups/)
    const g = { ...shape('g', { type: 'group', children: [] }), autoLayout: { ...autoLayout, gap: -2, justify: 'around' } }
    const e = errors(doc('site', [g]))
    expect(e).toMatch(/autoLayout.gap/)
    expect(e).toMatch(/autoLayout.justify/)
  })

  it('flags responsive overrides outside websites', () => {
    expect(errors(doc('deck', [shape('a', { responsive: { phone: { hidden: true } } })]))).toMatch(/only on websites/)
    expect(errors(doc('site', [shape('a', { responsive: { desktop: { hidden: true }, phone: { colour: 'red' } } })]))).toMatch(
      /only tablet and phone[\s\S]*colour is not an override/,
    )
  })
})
