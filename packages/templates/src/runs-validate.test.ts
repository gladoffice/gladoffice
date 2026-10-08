// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'

const cat = loadCatalog()

const text = (extra: Record<string, unknown>) => ({
  id: 't1',
  type: 'text',
  x: 10,
  y: 10,
  width: 400,
  height: 60,
  rotation: 0,
  opacity: 1,
  text: 'Hello world',
  fontFamily: 'Inter',
  fontSize: 24,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  color: '#111111',
  ...extra,
})

const doc = (schema: number, el: Record<string, unknown>) => ({
  schema,
  name: 'Runs',
  width: 1000,
  height: 1000,
  pages: [{ id: 'p1', background: '#ffffff', elements: [el] }],
})

describe('validator: text runs (schema 2)', () => {
  it('accepts schema 1 plain text and schema 2 runs', () => {
    expect(validateDocument(doc(1, text({})), cat)).toEqual([])
    const runs = [{ runs: [{ text: 'Hello ' }, { text: 'world', fontWeight: 700, color: '#ff0000' }] }]
    expect(validateDocument(doc(2, text({ paragraphs: runs })), cat)).toEqual([])
    expect(validateDocument(doc(3, text({})), cat).join()).toMatch(/schema/)
  })

  it('checks run fonts, colours, sizes and that the runs join to the text', () => {
    const bad = [
      {
        runs: [
          { text: 'Hello ', fontFamily: 'Comic Nope' },
          { text: 'there', color: 'reddish', fontSize: 9000, italic: 'yes' },
        ],
      },
    ]
    const errors = validateDocument(doc(2, text({ paragraphs: bad })), cat).join('\n')
    expect(errors).toContain('unknown run font "Comic Nope"')
    expect(errors).toContain('invalid color "reddish"')
    expect(errors).toContain('run fontSize out of range')
    expect(errors).toContain('run italic must be boolean')
    expect(errors).toContain('runs do not join')
  })

  it("checks a run font's script coverage", () => {
    const runs = [{ runs: [{ text: 'Hello ' }, { text: '你好', fontFamily: 'Inter' }] }]
    const errors = validateDocument(doc(2, text({ text: 'Hello 你好', paragraphs: runs })), cat)
    expect(errors.join()).toMatch(/cannot render Han/)
  })
})
