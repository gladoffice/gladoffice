// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Checks for scripts and CI: every checker takes --fail-on <level> and exits 5
// when a finding reaches it, printing its findings as always.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { audioCommand } from '../src/commands/audio'
import { designCommand } from '../src/commands/design'
import { docsCommand } from '../src/commands/docs'
import { gladdocCommand } from '../src/commands/gladdoc'
import { model3dCommand } from '../src/commands/model3d'
import { musicCommand } from '../src/commands/music'
import { sheetCommand } from '../src/commands/sheet'
import { slidesCommand } from '../src/commands/slides'
import { run, tempDir } from './helpers'

/** a workbook whose only finding is a warning (a number stored as text) */
async function workbook(rows: unknown[][]): Promise<string> {
  const dir = tempDir()
  const table = join(dir, 't.json')
  writeFileSync(table, JSON.stringify(rows))
  const out = join(dir, 'book.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
  return out
}

describe('--fail-on', () => {
  it('--fail-on exits 5 when a finding reaches the level, and 0 below it', async () => {
    const warned = await workbook([
      ['Item', 'Amount'],
      ['a', '12'],
      ['b', 3],
    ])
    const base = await run(['sheet', 'check', warned, '--json'])
    expect(base.code).toBe(0)
    expect(base.json().detail.counts).toMatchObject({ error: 0, warning: 1 })
    const below = await run(['sheet', 'check', warned, '--fail-on', 'error', '--json'])
    expect(below.code).toBe(0)
    expect(below.json().detail).toMatchObject({ fail_on: 'error', failed: false })
    for (const level of ['warning', 'info']) {
      const tripped = await run(['sheet', 'check', warned, '--fail-on', level, '--json'])
      expect(tripped.code).toBe(5)
      // the success envelope with the findings, not an error
      expect(tripped.json()).toMatchObject({
        status: 'ok',
        detail: { fail_on: level, failed: true },
      })
      expect(tripped.json().detail.issues.map((i: { code: string }) => i.code)).toEqual([
        'text_numbers',
      ])
    }
    const human = await run(['sheet', 'check', warned, '--fail-on', 'warning'])
    expect(human.code).toBe(5)
    expect(human.stdout).toContain('fails at --fail-on warning')
    const clean = await workbook([
      ['Item', 'Amount'],
      ['a', 1],
    ])
    expect((await run(['sheet', 'check', clean, '--fail-on', 'info'])).code).toBe(0)
  }, 240_000)

  it('--fail-on is refused with an unknown level or on a verb that is not a check', async () => {
    const book = await workbook([['a'], [1]])
    const level = await run(['sheet', 'check', book, '--fail-on', 'fatal', '--json'])
    expect(level.code).toBe(1)
    expect(level.json()).toMatchObject({ status: 'error', code: 'invalid_argument' })
    const verb = await run(['sheet', 'read', book, '--fail-on', 'error', '--json'])
    expect(verb.code).toBe(1)
    expect(verb.json()).toMatchObject({ status: 'error', code: 'invalid_argument' })
    expect(verb.json().message).toContain('sheet read')
  })

  it('every checker command offers --fail-on', () => {
    for (const command of [
      docsCommand,
      sheetCommand,
      slidesCommand,
      designCommand,
      musicCommand,
      audioCommand,
      model3dCommand,
      gladdocCommand,
    ])
      expect(
        command.options?.map((o) => o.name),
        command.name,
      ).toContain('fail-on')
  })
})
