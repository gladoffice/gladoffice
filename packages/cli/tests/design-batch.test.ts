// SPDX-License-Identifier: Apache-2.0
// What `design apply` answers about a rejected batch (docs/spec/agent-editors.md, MCP
// coverage › Op batches): unknown fields refused, every rejected op at once.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const T = 60_000

async function design(): Promise<string> {
  const file = join(tempDir(), 'deck.glad')
  const r = await run(['design', 'create', '--blank', '1280x720', '--out', file, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return file
}

async function apply(file: string, ops: unknown[], extra: string[] = []) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  const r = await run(['design', 'apply', file, '--ops', opsFile, ...extra, '--json'])
  return { code: r.code, json: r.json(), stdout: r.stdout }
}

const box = { op: 'addElement', page: 0, element: { type: 'shape', id: 'box', x: 10, y: 10 } }

describe('design apply batches', () => {
  it(
    'design ops refuse unknown fields with a did you mean',
    async () => {
      const file = await design()
      const before = readFileSync(file)
      const r = await apply(file, [
        box,
        { op: 'move', id: 'box', x: 40, foo: 1 },
        { op: 'setTransition', page: 0, effect: 'fade', durationMs: 600 },
        { op: 'setFill', id: 'box', fill: '#ff0000', colour: 'red' },
      ])
      expect(r.code, r.stdout).toBe(1)
      const errors = r.json.detail.failures.map((f: { index: number; message: string }) => [
        f.index,
        f.message,
      ])
      expect(errors).toHaveLength(3)
      expect(errors[0]).toEqual([1, expect.stringContaining('unknown field "foo"')])
      expect(errors[1]).toEqual([
        2,
        expect.stringContaining('"durationMs" (did you mean "duration"?)'),
      ])
      expect(errors[2]).toEqual([3, expect.stringContaining('unknown field "colour"')])
      expect(readFileSync(file).equals(before)).toBe(true)
    },
    T,
  )

  it(
    'a design dry run reports every rejected op with its index',
    async () => {
      const file = await design()
      const ops = [
        box,
        { op: 'move', id: 'nope', x: 40 },
        { op: 'setFill', id: 'box', fill: '#00ff00' },
        { op: 'setTransition', page: 0, effect: 'slide' },
        { op: 'resize', id: 'box', width: 200 },
      ]
      for (const extra of [['--dry-run'], []]) {
        const r = await apply(file, ops, extra)
        expect(r.code, r.stdout).toBe(1)
        expect(r.json.detail.failures.map((f: { index: number }) => f.index)).toEqual([1, 3])
        expect(r.json.detail.batch).toEqual({ total: 5, applied: 0, failed: 2, skipped: 3 })
        expect(r.json.message).toMatch(/2 ops rejected/)
      }
      // the ops after a rejection run on what the ones before made: box exists for resize
      const fixed = await apply(file, [ops[0], ops[2], ops[4]], ['--dry-run'])
      expect(fixed.code, fixed.stdout).toBe(0)
    },
    T,
  )
})
