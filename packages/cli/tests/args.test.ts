// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { flagString, parseArgs } from '../src/args'

describe('parseArgs', () => {
  it('a value flag given without its value is refused, never read as not given', () => {
    const r = parseArgs(['apply', '--template-page', '--page', '2'])
    expect(() => flagString(r, 'template-page')).toThrow(/--template-page needs a value/)
    expect(flagString(r, 'page')).toBe('2')
    expect(flagString(r, 'missing')).toBeUndefined()
  })

  it('splits positionals and flags', () => {
    const r = parseArgs(['convert', 'a.pdf', '--to', 'docx', '--force', '--out=x.docx', '-h'])
    expect(r.positionals).toEqual(['convert', 'a.pdf'])
    expect(r.flags).toEqual({ to: 'docx', force: true, out: 'x.docx', help: true })
  })

  it('never lets declared boolean flags swallow the next token', () => {
    const booleans = new Set(['json', 'force'])
    const r = parseArgs(['--json', 'info', 'a.docx'], booleans)
    expect(r.positionals).toEqual(['info', 'a.docx'])
    expect(r.flags).toEqual({ json: true })
    const c = parseArgs(['convert', '--force', 'scan.pdf', '--to', 'docx'], booleans)
    expect(c.positionals).toEqual(['convert', 'scan.pdf'])
    expect(c.flags).toEqual({ force: true, to: 'docx' })
  })

  it('reads -o as --out, never as a file name or as the value of the flag before it', () => {
    expect(parseArgs(['apply', 'a.xlsx', '-o', 'b.xlsx'])).toMatchObject({
      positionals: ['apply', 'a.xlsx'],
      flags: { out: 'b.xlsx' },
    })
    expect(parseArgs(['apply', 'a.xlsx', '--ops', '-o', 'b.xlsx']).flags).toEqual({
      ops: true,
      out: 'b.xlsx',
    })
  })

  it('refuses any other single-dash argument', () => {
    for (const arg of ['-f', '-out', '-o=b.xlsx', '-5'])
      expect(() => parseArgs(['apply', 'a.xlsx', arg, 'b.xlsx'])).toThrow(
        `unknown option ${arg.split('=')[0]}`,
      )
  })

  it('keeps a lone -, a negative number as a value and everything after --', () => {
    const r = parseArgs(['read', '-', '--target', '-16', '--', '-o', '-x.docx'])
    expect(r.positionals).toEqual(['read', '-', '-o', '-x.docx'])
    expect(r.flags).toEqual({ target: '-16' })
  })

  it('treats a trailing flag as boolean and stops at --', () => {
    const r = parseArgs(['open', '--json', '--', '--weird-name.docx'])
    expect(r.flags).toEqual({ json: true })
    expect(r.positionals).toEqual(['open', '--weird-name.docx'])
  })
})
