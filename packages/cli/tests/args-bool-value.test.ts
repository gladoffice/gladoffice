// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { flagBool, parseArgs } from '../src/args'

describe('boolean flags reject =values', () => {
  it('--force=false used to be read as --force (flagBool ignored the value)', () => {
    // On main: parseArgs stored the string 'false' and flagBool() treated any
    // present key as true — silently overwriting files the user declined to.
    expect(() => parseArgs(['convert', '--force=false', 'a.docx'], new Set(['force']))).toThrow(
      /boolean flag/,
    )
  })

  it('the usage error names only spellings the parser actually supports', () => {
    // There is no --no-<flag> negation in parseArgs (--no-force would store
    // flags['no-force']=true and be silently ignored), so the error must not
    // suggest it.
    expect(() => parseArgs(['--force=false'], new Set(['force']))).toThrow(
      '--force is a boolean flag; use --force, not --force=<value>',
    )
  })

  it('plain boolean flags and string =values keep working', () => {
    const a = parseArgs(['convert', '--force', 'a.docx'], new Set(['force']))
    expect(flagBool(a, 'force')).toBe(true)
    const b = parseArgs(['convert', '--out=x.docx', 'a.docx'], new Set(['force']))
    expect(b.flags.out).toBe('x.docx')
  })
})

describe('a boolean flag given a value on the command line', () => {
  it('answers a JSON usage error, not a stack trace', async () => {
    const { run } = await import('./helpers')
    const r = await run(['docs', 'read', 'a.docx', '--full=true', '--json'])
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({
      status: 'error',
      command: 'docs',
      error: 'invalid_argument',
      message: '--full is a boolean flag; use --full, not --full=<value>',
    })
    const human = await run(['docs', 'read', 'a.docx', '--full=true'])
    expect(human.code).toBe(1)
    expect(human.stderr).toContain('--full is a boolean flag')
  })
})
