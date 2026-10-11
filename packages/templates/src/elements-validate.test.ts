// SPDX-License-Identifier: MIT
// The validator knows every element type the editor makes, and lets an imported
// deck keep fonts that are not self-hosted (docs/spec/agent-editors.md).
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'
import { isDesignWarning } from '../scripts/validate-rules.mjs'

const cat = loadCatalog()

const box = { x: 100, y: 100, width: 400, height: 200, rotation: 0, opacity: 1 }

const table = (extra: Record<string, unknown> = {}) => ({
  id: 'tbl',
  type: 'table',
  ...box,
  columns: [200, 200],
  rows: [
    { height: 100, cells: [{ text: 'A' }, { text: 'B', fill: '#eeeeee' }] },
    { height: 100, cells: [{ text: 'C' }, { text: '' }] },
  ],
  fontFamily: 'Inter',
  fontSize: 24,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  color: '#1f232d',
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  padding: 10,
  borderColor: '#9aa1ad',
  borderWidth: 1,
  ...extra,
})

const chart = (extra: Record<string, unknown> = {}) => ({
  id: 'chr',
  type: 'chart',
  ...box,
  chart: {
    type: 'column',
    categories: ['Q1', 'Q2'],
    series: [{ name: 'Sales', values: [1, null] }],
    legend: 'bottom',
    ...extra,
  },
})

const media = (extra: Record<string, unknown> = {}) => ({
  id: 'vid',
  type: 'media',
  ...box,
  kind: 'video',
  src: 'data:video/mp4;base64,AAAA',
  mimeType: 'video/mp4',
  ...extra,
})

const text = (fontFamily: string, value = 'Quarterly results') => ({
  id: 'txt',
  type: 'text',
  ...box,
  text: value,
  fontFamily,
  fontSize: 24,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  color: '#111111',
})

const doc = (elements: unknown[], kind?: string) => ({
  schema: 3,
  name: 'Elements',
  width: 1920,
  height: 1080,
  ...(kind ? { kind } : {}),
  pages: [{ id: 'p1', background: '#ffffff', elements }],
})

const errorsOf = (d: unknown) =>
  (validateDocument(d, cat) as string[]).filter((m) => !isDesignWarning(m))
const warningsOf = (d: unknown) =>
  (validateDocument(d, cat) as string[]).filter((m) => isDesignWarning(m))

describe('validator: table, chart and media elements', () => {
  it('a deck with a table, a chart and a video passes design_check', () => {
    expect(validateDocument(doc([table(), chart(), media()], 'deck'), cat)).toEqual([])
    expect(validateDocument(doc([media({ kind: 'audio', src: 'blob:x' })]), cat)).toEqual([])
  })

  it('reports a broken table, chart or media element', () => {
    const rows = [{ height: 100, cells: [{ text: 'A' }] }]
    expect(errorsOf(doc([table({ rows })])).join()).toMatch(/one cell per column/)
    expect(errorsOf(doc([table({ columns: [] })])).join()).toMatch(/columns/)
    expect(errorsOf(doc([table({ borderColor: 'nope' })])).join()).toMatch(/invalid color/)
    expect(errorsOf(doc([chart({ type: 'gantt' })])).join()).toMatch(/chart type/)
    expect(errorsOf(doc([chart({ series: [{ name: 'S' }] })])).join()).toMatch(/series/)
    expect(errorsOf(doc([media({ kind: 'film' })])).join()).toMatch(/kind/)
    expect(errorsOf(doc([media({ src: 'https://example.com/a.mp4' })])).join()).toMatch(/src/)
  })
})

describe('validator: fonts that are not self-hosted', () => {
  it("a deck's fonts that are not self-hosted are warnings, a design's are errors", () => {
    const deck = doc([text('Calibri', '季度业绩'), table({ fontFamily: 'Calibri' })], 'deck')
    expect(errorsOf(deck)).toEqual([])
    expect(warningsOf(deck).join('\n')).toMatch(/Calibri/)
    const design = doc([text('Calibri')], 'design')
    expect(errorsOf(design).join()).toMatch(/unknown font "Calibri"/)
    expect(errorsOf(doc([table({ fontFamily: 'Calibri' })])).join()).toMatch(/unknown font/)
  })

  it('a self-hosted font in a deck still has to cover the text', () => {
    expect(errorsOf(doc([text('Inter', '季度业绩')], 'deck')).join()).toMatch(/cannot render Han/)
  })
})
