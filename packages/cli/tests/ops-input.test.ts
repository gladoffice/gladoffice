// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { closeSync, mkdtempSync, openSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { parseOps } from '../src/formats/pptx'
import { MAX_TRANSFER_BYTES } from '../src/mcp/files'
import {
  MAX_OPS_BYTES,
  parseOpsArray,
  parseOpsJson,
  readOpsInput,
  readOpsStream,
} from '../src/ops-input'
import { EXIT } from '../src/result'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function ctx(cwd: string) {
  return { cwd, env: { ...process.env, GLADOFFICE_ALLOWED_ROOTS: '' } }
}

/** Sparse file: stat reports the size without writing the bytes. */
function sparseFile(dir: string, name: string, bytes: number): string {
  const file = join(dir, name)
  writeFileSync(file, '')
  truncateSync(file, bytes)
  return file
}

describe('readOpsInput size cap', () => {
  it('shares the MCP transfer ceiling so base64 pictures in ops fit', () => {
    expect(MAX_OPS_BYTES).toBe(MAX_TRANSFER_BYTES)
    expect(MAX_OPS_BYTES).toBe(256 * 1024 * 1024)
  })

  it('rejects oversized ops files with resource_limit', () => {
    const dir = tempDir('gladoffice-ops-')
    const file = sparseFile(dir, 'big.json', MAX_OPS_BYTES + 1)
    let err: unknown
    try {
      readOpsInput({ positionals: [], flags: { ops: file } }, ctx(dir))
    } catch (e) {
      err = e
    }
    expect(err).toMatchObject({ exitCode: EXIT.file, code: 'resource_limit' })
  })

  it('stops an oversized stream at the cap while accumulating', () => {
    const dir = tempDir('gladoffice-ops-')
    const fd = openSync(sparseFile(dir, 'stream.json', MAX_OPS_BYTES + 1), 'r')
    try {
      expect(() => readOpsStream(fd, 'stdin')).toThrow(/ops input too large: stdin/)
    } finally {
      closeSync(fd)
    }
  })

  it('reads a small stream to its end', () => {
    const dir = tempDir('gladoffice-ops-')
    const file = join(dir, 'stream.json')
    writeFileSync(file, '{"ops":[]}')
    const fd = openSync(file, 'r')
    try {
      expect(readOpsStream(fd, 'stdin')).toBe('{"ops":[]}')
    } finally {
      closeSync(fd)
    }
  })

  it('keeps every chunk intact when the stream spans several reads', () => {
    const dir = tempDir('gladoffice-ops-')
    const file = join(dir, 'stream.json')
    const text = 'a'.repeat(1024 * 1024) + 'b'.repeat(1024 * 1024) + 'c'.repeat(512 * 1024)
    writeFileSync(file, text)
    const fd = openSync(file, 'r')
    try {
      expect(readOpsStream(fd, 'stdin')).toBe(text)
    } finally {
      closeSync(fd)
    }
  })

  it('accepts small ops files', () => {
    const dir = tempDir('gladoffice-ops-')
    const file = join(dir, 'small.json')
    writeFileSync(file, '{"ops":[]}')
    const r = readOpsInput({ positionals: [], flags: { ops: file } }, ctx(dir))
    expect(r.text).toBe('{"ops":[]}')
    expect(r.source).toBe(file)
  })
})

it('reads plain and wrapped ops and reports malformed JSON with its source', () => {
  const ops = [{ op: 'addBlankSlide' }]
  const malformed = '{'
  let detail = ''
  try {
    JSON.parse(malformed)
  } catch (err) {
    detail = (err as Error).message
  }
  for (const parse of [parseOpsArray, parseOps]) {
    expect(parse(JSON.stringify(ops), 'stdin')).toEqual(ops)
    expect(parse(JSON.stringify({ ops }), 'stdin')).toEqual(ops)
    expect(() => parse(malformed, 'stdin')).toThrow(
      expect.objectContaining({
        code: 'invalid_json',
        exitCode: EXIT.usage,
        message: `stdin: not valid JSON (${detail})`,
      }),
    )
  }
})

it('preserves the different batch validation rules for slides and other formats', () => {
  expect(parseOps('{"ops":[]}', 'batch')).toEqual([])
  expect(parseOpsArray('[null]', 'batch')).toEqual([null])
  for (const [parse, input, message] of [
    [parseOpsArray, '[]', 'batch: expected a non-empty array of ops'],
    [parseOpsArray, '{}', 'batch: expected a non-empty array of ops'],
    [parseOps, '{}', 'batch: expected an array of ops or { "ops": [...] }'],
    [parseOps, '[null]', 'batch: ops[0] must be an object with a string "op"'],
  ] as const) {
    expect(() => parse(input, 'batch')).toThrow(
      expect.objectContaining({ code: 'invalid_argument', exitCode: EXIT.usage, message }),
    )
  }
})

it('distinguishes a missing ops array from an empty one', () => {
  expect(parseOpsJson('{"ops":null}', 'stdin')).toBeNull()
  expect(parseOpsJson('{"ops":[]}', 'stdin')).toEqual([])
})
