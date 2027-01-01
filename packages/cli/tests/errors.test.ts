// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CommandRegistry } from '../src/registry'
import { classifyOpError } from '../src/op-errors'
import { makeWorkbook, run, tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')
const PPTX = join(REPO, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')

const TEXT = [{ runs: [{ text: 'x' }] }]

function copyOf(src: string, name: string): { dir: string; file: string } {
  const dir = tempDir()
  const file = join(dir, name)
  writeFileSync(file, readFileSync(src))
  return { dir, file }
}

describe('structured errors', () => {
  it('names the reason for command-line mistakes', async () => {
    const unknown = (await run(['frobnicate', '--json'])).json()
    expect(unknown).toMatchObject({ status: 'error', exit_code: 1, code: 'unknown_command' })
    expect(unknown.suggestion).toContain('gladoffice help')
    expect(unknown.detail.commands).toContain('info')

    const option = (await run(['info', DOCX, '--dry-run', '--json'])).json()
    expect(option).toMatchObject({ code: 'unknown_option' })
    expect(option.suggestion).toContain('gladoffice help info')

    // a value option without its value is refused before the command does anything: the
    // missing file is never read, so no partial render is written
    const out = tempDir()
    const bare = (
      await run(['render', join(out, 'missing.pdf'), '--out', out, '--grid', '--tile', '--json'])
    ).json()
    expect(bare).toMatchObject({ code: 'missing_argument', message: '--tile needs a value' })
    // --embed-fonts may stand alone (all)
    const fonts = (
      await run(['convert', join(out, 'missing.docx'), '--to', 'pdf', '--embed-fonts', '--json'])
    ).json()
    expect(fonts.code).not.toBe('missing_argument')

    expect((await run(['info', '--json'])).json().code).toBe('missing_argument')
    expect((await run(['convert', DOCX, '--json'])).json().code).toBe('missing_argument')
    expect((await run(['convert', DOCX, '--to', 'pptx', '--json'])).json()).toMatchObject({
      code: 'unsupported',
    })
    expect((await run(['guide', 'foo', '--json'])).json().code).toBe('invalid_argument')
    expect((await run(['docs', 'reed', DOCX, '--json'])).json().code).toBe('invalid_argument')
    expect((await run(['docs', '--json'])).json().code).toBe('missing_argument')
    expect((await run(['sheet', '--json'])).json().code).toBe('missing_argument')
  })

  it('separates file errors that share exit code 2', async () => {
    const missing = (await run(['info', '/nonexistent/x.docx', '--json'])).json()
    expect(missing).toMatchObject({ exit_code: 2, code: 'file_not_found' })

    const { dir } = copyOf(DOCX, 'in.docx')
    const csv = join(dir, 'd.csv')
    writeFileSync(csv, 'a,b\n1,2\n')
    expect((await run(['convert', csv, '--to', 'xlsx', '--json'])).code).toBe(0)
    const exists = (await run(['convert', csv, '--to', 'xlsx', '--json'])).json()
    expect(exists).toMatchObject({ exit_code: 2, code: 'output_exists' })
    expect(exists.suggestion).toContain('--force')
  })

  it('prints the suggestion as a hint line in human mode', async () => {
    const r = await run(['frobnicate'])
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('gladoffice: unknown command: frobnicate')
    expect(r.stderr).toContain('hint: run `gladoffice help`')
  })

  it('lifts ranges, ids and usage lines out of guided op errors', () => {
    const range = classifyOpError(
      0,
      'setText',
      'op "setText": slide index 99 is out of range (0-4).',
    )
    expect(range).toMatchObject({ code: 'out_of_range', valid_range: [0, 4] })

    const target = classifyOpError(
      2,
      'setText',
      'op "setText": no element "e_999" on slide 0. Available: [sp_0 (e_2), sp_1 (e_3)].\nUsage: setText {target, text} Nothing was applied (atomic) — fix this op and resend the whole transaction.',
    )
    // ids only, the durable ones a read lists; the executor's transaction prose is gone
    expect(target).toMatchObject({
      code: 'target_not_found',
      available: ['e_2', 'e_3'],
      usage: 'Usage: setText {target, text}',
    })
    expect(target.message).not.toContain('Nothing was applied')
    const typo = classifyOpError(
      0,
      'setText',
      'op "setText": no element "sp_1x" on slide 0. Available: [sp_0 (e_2), sp_1 (e_3)].',
    )
    expect(typo.did_you_mean).toBe('e_3')

    const field = classifyOpError(
      0,
      'setFill',
      'setFill: unknown field "colour" (did you mean "color"?); allowed: target, color',
    )
    expect(field).toMatchObject({ code: 'unknown_field', field: 'colour', did_you_mean: 'color' })

    const unknown = classifyOpError(
      1,
      'frob',
      'unknown op "frob". Supported ops: [setText, addElement].',
    )
    // the list once, in `supported`: the message comes back as the error's own too
    expect(unknown).toMatchObject({
      code: 'unknown_op',
      message: 'unknown op "frob"',
      supported: ['setText', 'addElement'],
    })

    expect(classifyOpError(0, 'delete_blocks', 'No matching blocks for the target.').code).toBe(
      'target_not_found',
    )
    expect(
      classifyOpError(0, 'delete_blocks', 'No matching paragraphs; the document was not changed.')
        .code,
    ).toBe('target_not_found')
    expect(
      classifyOpError(
        0,
        'replace_blocks',
        'block index invalid or out of range (the document has 41 blocks); call get_document_context',
      ),
    ).toMatchObject({ code: 'out_of_range', valid_range: [0, 40] })

    expect(classifyOpError(0, 'setFill', 'op "setFill": "color" must be a hex color.').code).toBe(
      'op_rejected',
    )

    const group = classifyOpError(
      0,
      'ungroup',
      'op "ungroup": no group "g_9" on slide 1. Available groups: [g_1, g_2].',
    )
    expect(group).toMatchObject({ code: 'target_not_found', available: ['g_1', 'g_2'] })
    expect(group.did_you_mean).toBe('g_1')
  })

  it('reports slides op failures with reason, range and suggestion', async () => {
    const { dir, file } = copyOf(PPTX, 'deck.pptx')
    const ops = join(dir, 'ops.json')

    writeFileSync(
      ops,
      JSON.stringify([{ op: 'setText', target: { slide: 99, el: 'e_1' }, paragraphs: TEXT }]),
    )
    const range = (await run(['slides', 'apply', file, '--ops', ops, '--json'])).json()
    expect(range).toMatchObject({ exit_code: 1, code: 'out_of_range' })
    expect(range.detail.failures[0]).toMatchObject({
      index: 0,
      op: 'setText',
      code: 'out_of_range',
    })
    expect(range.detail.failures[0].valid_range[0]).toBe(0)
    expect(range.suggestion).toContain('between 0 and')

    writeFileSync(
      ops,
      JSON.stringify([{ op: 'setText', target: { slide: 0, el: 'e_nope' }, paragraphs: TEXT }]),
    )
    const target = (await run(['slides', 'apply', file, '--ops', ops, '--json'])).json()
    expect(target).toMatchObject({ code: 'target_not_found' })
    expect(target.detail.failures[0].available.length).toBeGreaterThan(0)
    expect(target.suggestion).toContain('gladoffice slides read')

    writeFileSync(ops, JSON.stringify([{ op: 'frobnicate', target: { slide: 0 } }]))
    const unknown = (await run(['slides', 'apply', file, '--ops', ops, '--json'])).json()
    expect(unknown).toMatchObject({ code: 'unknown_op' })
    expect(unknown.detail.failures[0].supported).toContain('setText')

    const flag = (await run(['slides', 'read', file, '--slide', '99', '--json'])).json()
    expect(flag).toMatchObject({ code: 'out_of_range' })
    expect(flag.detail.valid_range[0]).toBe(0)
    expect(readFileSync(file).equals(readFileSync(PPTX))).toBe(true)
  })

  it('reports docs op failures the same way', async () => {
    const { dir, file } = copyOf(DOCX, 'doc.docx')
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'frobnicate', target: { blockIndexes: [0] } }]))
    const unknown = (await run(['docs', 'apply', file, '--ops', ops, '--json'])).json()
    expect(unknown).toMatchObject({ exit_code: 1, code: 'unknown_op' })
    expect(unknown.suggestion).toContain('gladoffice guide docs')

    // a shortened op name gets the real one, and the message names the op's own index
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'setFont', target: { blockIndexes: [0] }, bold: true },
        { op: 'setHeading', target: { blockIndexes: [0] }, level: 1 },
      ]),
    )
    const short = (await run(['docs', 'apply', file, '--ops', ops, '--json'])).json()
    expect(short.detail.failures[0]).toMatchObject({ index: 1, did_you_mean: 'setHeadingLevel' })
    expect(short.message).toMatch(/^op 1 \(setHeading\) rejected: unknown op/)
    expect(short.message).not.toContain('op #0')

    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'replace_blocks', startBlockIndex: 9999, endBlockIndex: 9999, html: '<p>x</p>' },
      ]),
    )
    const blocks = (await run(['docs', 'apply', file, '--ops', ops, '--json'])).json()
    expect(blocks.code).toBe('out_of_range')
    expect(blocks.detail.failures[0]).toMatchObject({
      code: 'out_of_range',
      valid_range: [0, 40],
    })
    expect(blocks.suggestion).toContain('gladoffice docs read')

    const range = (await run(['docs', 'read', file, '--range', '5000-6000', '--json'])).json()
    expect(range).toMatchObject({ code: 'out_of_range' })
    expect(range.detail.valid_range[0]).toBe(0)
    expect((await run(['docs', 'read', file, '--range', 'abc', '--json'])).json().code).toBe(
      'invalid_argument',
    )
  })

  it('reports sheet errors with the sheet list', async () => {
    const dir = tempDir()
    const file = await makeWorkbook(dir)
    const missing = (await run(['sheet', 'read', file, '--sheet', 'Nope', '--json'])).json()
    expect(missing).toMatchObject({ code: 'sheet_not_found' })
    expect(missing.detail.sheets.length).toBeGreaterThan(0)

    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'frobnicate' }]))
    const unknown = (await run(['sheet', 'apply', file, '--ops', ops, '--json'])).json()
    expect(unknown).toMatchObject({ code: 'unknown_op' })
    expect(unknown.detail.supported).toContain('setCell')
    expect(unknown.suggestion).toContain('gladoffice guide sheets')
  })
})

describe('did-you-mean for ops', () => {
  it('suggests the nearest op and element id', () => {
    const op = classifyOpError(
      0,
      'setTxt',
      'unknown op "setTxt". Supported ops: [setText, setFill].',
    )
    expect(op.did_you_mean).toBe('setText')
    const el = classifyOpError(
      0,
      'setText',
      'op "setText": no element "e_22" on slide 0. Available: [sp_0 (e_2), sp_1 (e_3)].',
    )
    expect(el.did_you_mean).toBe('e_2')
  })

  it('unknown_op suggests an op of the same verb and ending', () => {
    const supported =
      'Supported ops: [addBlankSlide, addSlideWithLayout, deleteSlide, duplicateSlide, setText].'
    const guess = (op: string) =>
      classifyOpError(0, op, `unknown op "${op}". ${supported}`).did_you_mean
    expect(guess('addSlide')).toBe('addBlankSlide')
    expect(guess('removeSlide')).toBe('deleteSlide')
    expect(guess('copySlide')).toBe('duplicateSlide')
    expect(guess('updateText')).toBe('setText')
    expect(guess('frobnicate')).toBeUndefined()
  })
})

describe('a bundle replaced under a running process', () => {
  it('a chunk deleted by a rebuild answers restart_required, not conversion_failed', async () => {
    const registry = new CommandRegistry().register({
      name: 'lazy',
      summary: 'test command',
      usage: 'lazy',
      async run() {
        // what Node throws when bin/gladoffice rebuilt dist/ and pruned the chunk this process wants
        throw Object.assign(
          new Error(
            "Cannot find module '/x/node_modules/gladoffice/dist/chunk-ABC123.mjs' imported from /x/node_modules/gladoffice/dist/gladoffice.mjs",
          ),
          { code: 'ERR_MODULE_NOT_FOUND' },
        )
      },
    })
    const j = (await run(['lazy', '--json'], { registry })).json()
    expect(j).toMatchObject({ status: 'error', code: 'restart_required' })
    expect(j.message).toBe('gladoffice was updated while running; restart the MCP server')
  })

  it('a missing lazy command module answers restart_required and names the CLI meanwhile', async () => {
    const registry = new CommandRegistry().register({
      name: 'lazy',
      summary: 'test command',
      usage: 'lazy',
      async run() {
        throw Object.assign(
          new Error(
            "Cannot find module '/x/dist/lazy-commands-audio-run.mjs' imported from /x/dist/gladoffice.mjs",
          ),
          { code: 'ERR_MODULE_NOT_FOUND' },
        )
      },
    })
    const j = (await run(['lazy', '--json'], { registry })).json()
    expect(j).toMatchObject({ status: 'error', code: 'restart_required' })
    expect(j.suggestion).toContain('packages/cli/bin/gladoffice <command>')
  })
})
