// SPDX-License-Identifier: Apache-2.0
// `design read` reports a laid-out page's boxes as its layout places them, and `design apply`
// places by the same boxes (docs/spec/agent-editors.md, Layout ops; trial 2026-12-11: stored
// boxes 640 px below the layout put a form below its section).
import { copyFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

// the trial's event page, its pictures swapped for 8 px ones; its stored section boxes are stale
const EVENT = join(__dirname, 'fixtures/design/event-stale-layout.glad')
const SIGNUP = 'ExFjMq0nOK'
const STORED_SIGNUP_Y = 2930

type El = { id: string; x: number; y: number; height: number; children?: El[] }

async function read(file: string): Promise<El[]> {
  const r = await run(['design', 'read', file, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return r.json().detail.pages[0].elements
}

async function placedInSignup(add: (y: number) => object) {
  const file = join(tempDir(), 'event.glad')
  copyFileSync(EVENT, file)
  const signup = (await read(file)).find((el) => el.id === SIGNUP)!
  expect(signup.y).toBeLessThan(STORED_SIGNUP_Y)
  const ops = join(tempDir(), 'ops.json')
  writeFileSync(ops, JSON.stringify([add(signup.y + 100)]))
  const r = await run(['design', 'apply', file, '--ops', ops, '--json'])
  expect(r.code, r.stdout).toBe(0)
  const after = (await read(file)).find((el) => el.id === SIGNUP)!
  const added = after.children!.find((c) => c.id === 'added')
  expect(added, JSON.stringify(after.children?.map((c) => c.id))).toBeDefined()
  expect(after.y + added!.y).toBe(signup.y + 100)
}

describe('design read on a laid-out page', () => {
  it('a form control placed at a y inside the section design read reports lands in that section', async () => {
    await placedInSignup((y) => ({
      op: 'addFormControl',
      page: 0,
      control: 'text',
      id: 'added',
      label: 'Your name',
      x: 840,
      y,
      width: 440,
      height: 64,
    }))
  }, 60_000)

  it("the trial's five-control form placed by design read's boxes lands in the signup section, none at y 0", async () => {
    const file = join(tempDir(), 'event.glad')
    copyFileSync(EVENT, file)
    const signup = (await read(file)).find((el) => el.id === SIGNUP)!
    // the trial's batch (2026-12-11), its y measured from the section's top
    const rows: [string, string, number, number, number][] = [
      ['fName', 'text', 100, 440, 64],
      ['fEmail', 'email', 184, 440, 64],
      ['fRole', 'select', 268, 440, 64],
      ['fNews', 'checkbox', 352, 440, 32],
      ['fGo', 'button', 400, 220, 56],
    ]
    const ops = join(tempDir(), 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify(
        rows.map(([id, control, dy, width, height]) => ({
          op: 'addFormControl',
          page: 0,
          control,
          id,
          label: id,
          ...(control === 'select' ? { options: ['A', 'B'] } : {}),
          x: 840,
          y: signup.y + dy,
          width,
          height,
        })),
      ),
    )
    const r = await run(['design', 'apply', file, '--ops', ops, '--json'])
    expect(r.code, r.stdout).toBe(0)
    const page = await read(file)
    const after = page.find((el) => el.id === SIGNUP)!
    expect(page.map((el) => el.id)).toEqual((await read(EVENT)).map((el) => el.id))
    for (const [id, , dy] of rows) {
      const c = after.children!.find((el) => el.id === id)
      expect(c, id).toBeDefined()
      expect([after.x + c!.x, after.y + c!.y], id).toEqual([840, signup.y + dy])
    }
  }, 60_000)

  it('an element placed at a y inside the section design read reports lands in that section', async () => {
    await placedInSignup((y) => ({
      op: 'addElement',
      page: 0,
      element: { type: 'text', id: 'added', text: 'Seats are free', x: 840, y, width: 440 },
    }))
  }, 60_000)
})
