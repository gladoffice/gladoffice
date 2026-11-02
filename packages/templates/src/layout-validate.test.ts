// SPDX-License-Identifier: MIT
// Auto layout, sizing and breakpoints in templates and documents (docs/spec/auto-layout.md,
// Template validator).
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'
import { scaledTextProblems, validatePages } from '../scripts/validate-rules.mjs'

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

  it('warns about a full-width section fixed at the design width in an auto-layout column', () => {
    const column = { ...autoLayout, direction: 'column', gap: 0 }
    const band = (width: string) => shape('band', { width: 1440, layout: { width } })
    const warnings = (d: unknown) => validateDocument(d, cat).warnings.map((w: { code: string }) => w.code)
    expect(warnings(doc('site', [band('fixed')], { autoLayout: column }))).toContain('full-width-fixed')
    expect(warnings(doc('site', [band('fill')], { autoLayout: column }))).not.toContain('full-width-fixed')
  })

  it('warns about a text pulled up into the text above that no measurement left apart', () => {
    const text = (id: string, role: string, t: number) => ({ ...shape(id, { type: 'text', role, src: undefined, text: id, fontSize: 20, lineHeight: 1.2, layout: { width: 'fixed', height: 'hug', margin: { t, r: 0, b: 0, l: 0 } } }) })
    const hero = { ...shape('hero', { type: 'group', role: undefined, src: undefined, children: [text('title', 'title', 0), text('sub', 'subtitle', -27.1)] }), autoLayout: { ...autoLayout, direction: 'column', gap: 0 } }
    const tpl = { id: 'website-fixture-g1', category: 'website', width: 1440, height: 900, pages: [{ id: 'home', elements: [hero] }] }
    const codes = (measured: string[]) =>
      validatePages(tpl, { ...cat, TEXT_GAPS_MEASURED: new Map([[tpl.id, new Set(measured)]]) }, { minElements: 0 }).warnings.map((w: { code: string }) => w.code)
    expect(codes([])).toContain('text-overlaps-previous')
    expect(codes(['home/title>sub@-27.1'])).not.toContain('text-overlaps-previous')
    // a saved document has no record: the check is the templates'
    expect(validateDocument(doc('site', [hero]), cat).warnings.map((w: { code: string }) => w.code)).not.toContain('text-overlaps-previous')
  })

  it('flags reading text in scaled art in a template', () => {
    const text = (id: string, role: string, extra: Record<string, unknown> = {}) => ({ ...shape(id, { type: 'text', role, src: undefined, text: 'Hello', fontSize: 16 }), ...extra })
    const art = (children: unknown[]) => ({ ...shape('art', { type: 'group', role: undefined, src: undefined, children }), scaleContent: true })
    const tpl = (category: string, elements: unknown[]) => ({ category, pages: [{ id: 'home', elements }] })
    const inner = { ...shape('inner', { type: 'group', role: undefined, src: undefined }), children: [text('t2', 'body')] }
    const bad = tpl('website', [art([text('t1', 'heading'), inner, text('lbl', 'label'), text('gone', 'body', { hidden: true })])])
    expect(scaledTextProblems(bad)).toEqual(['page home: reading text in scaled art (scaleContent), it shrinks with the page on a phone: t1, t2'])
    expect(scaledTextProblems(tpl('mobile-app', [art([text('t1', 'nav')])]))).toHaveLength(1)
    // outside scaled art, a label in it, or a deck: nothing to report
    expect(scaledTextProblems(tpl('website', [text('t1', 'heading'), art([text('lbl', 'label')])]))).toEqual([])
    expect(scaledTextProblems(tpl('presentation', [art([text('t1', 'heading')])]))).toEqual([])
  })
})
