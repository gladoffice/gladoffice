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
      tool: 'docs',
      code: 'invalid_argument',
      message: '--full is a boolean flag; use --full, not --full=<value>',
    })
    const human = await run(['docs', 'read', 'a.docx', '--full=true'])
    expect(human.code).toBe(1)
    expect(human.stderr).toContain('--full is a boolean flag')
  })
})

describe('a single-dash argument on the command line', () => {
  it('is an unknown option, answered before the command writes anything', async () => {
    const { run } = await import('./helpers')
    const r = await run(['sheet', 'apply', 'a.xlsx', '--ops', 'ops.json', '-f', 'b.xlsx', '--json'])
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({ code: 'unknown_option', message: 'unknown option -f' })
    // -o where the command has no --out
    const out = await run(['info', 'a.xlsx', '-o', 'b.xlsx', '--json'])
    expect(out.json()).toMatchObject({ code: 'unknown_option' })
  })
})

describe('boolean flags are per command', () => {
  it('a flag that is boolean in one command takes a value in another (music harmonize --track)', async () => {
    const { defaultRegistry, parseCliArgs } = await import('../src/cli')
    const registry = defaultRegistry()
    const music = parseCliArgs(
      ['music', 'harmonize', 'x.gladmusic', '--section', 'a', '--track', 't1'],
      registry,
    )
    expect(music.flags.track).toBe('t1')
    expect(music.positionals).toEqual(['music', 'harmonize', 'x.gladmusic'])
    expect(parseCliArgs(['music', 'harmonize', 'x', '--track=t1'], registry).flags.track).toBe('t1')
    const docs = parseCliArgs(['docs', 'apply', 'a.docx', '--track', 'b.docx'], registry)
    expect(docs.flags.track).toBe(true)
    expect(docs.positionals).toEqual(['docs', 'apply', 'a.docx', 'b.docx'])
    // global flags before the command stay boolean
    expect(parseCliArgs(['--json', 'info', 'a.docx'], registry).positionals).toEqual([
      'info',
      'a.docx',
    ])
  })
})
