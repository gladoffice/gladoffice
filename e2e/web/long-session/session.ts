// SPDX-License-Identifier: Apache-2.0
// One long session in one tab (docs/testing/long-sessions.md): seeded ordinary edits, undo and
// redo, saves and reopenings, then what a user would look at after an hour of work.
import { readFileSync } from 'node:fs'
import { expect, type CDPSession, type Locator, type Page } from '@playwright/test'
import {
  closeActive,
  dropFile,
  editor,
  recoveryBytes,
  type EditorRoot,
  type Kind,
} from '../helpers'
import { rng } from '../../../tools/fuzz-smoke/rng.mjs'
import { save } from '../offline-saves'
import { twelfth } from './parts'

export type Pick = (below: number) => number

export interface Session {
  kind: Kind
  /** its name here, where one editor has several kinds of document */
  title?: string
  name: string
  bytes: () => Uint8Array | Promise<Uint8Array>
  /** ready for the next edit, with the focus in the document */
  ready?: (page: Page, root: EditorRoot) => Promise<void>
  /** ordinary edits by name, each with how often it comes */
  edits: Record<string, [weight: number, run: (at: At) => Promise<void>]>
  /** the document as the editor shows it; the same text for the same document */
  shows: (page: Page, root: EditorRoot) => Promise<string>
  /** whether two texts of `shows` are the same document, where a drawing may differ a little */
  alike?: (a: string, b: string) => boolean
  /** how many edits stay under the history's own limit */
  undoable?: number
}

export interface At {
  page: Page
  root: EditorRoot
  pick: Pick
}

type Point = readonly [x: number, y: number]

/** A press at `from`, moved to `to` as a hand does, and let go. */
export async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 5 })
  await page.mouse.up()
}

/** What `read` gives once two readings are the same. */
export async function still(read: () => Promise<string>): Promise<string> {
  let last: string | undefined
  await expect
    .poll(
      async () => {
        const before = last
        last = await read()
        return last === before
      },
      { intervals: [100] },
    )
    .toBe(true)
  return last!
}

// a website is read page by page, and on a busy machine one reading took over 15 s
const READING = 120_000

const undoButton = (root: EditorRoot) => root.getByRole('button', { name: /^Undo/ }).first()
const redoButton = (root: EditorRoot) => root.getByRole('button', { name: /^Redo/ }).first()

/** Presses `button` until it has nothing more to do, or `times`. */
async function press(button: Locator, times = 1000): Promise<number> {
  let pressed = 0
  while (pressed < times) {
    // off while the step before is still being done, or for good
    try {
      await expect(button).toBeEnabled({ timeout: 1500 })
    } catch {
      break
    }
    await button.click()
    pressed++
  }
  return pressed
}

interface Report {
  edits: Record<string, number>
  saves: number
  faults: string[]
  /** after a forced collection: edits so far, MB of script memory, elements, listeners, length shown */
  memory: { edits: number; mb: number; nodes: number; listeners: number; length: number }[]
}

interface Options {
  seed: number
  edits: number
  minutes: number
  /** a file that does not show what the editor did */
  keep: (name: string, bytes: Uint8Array) => void
}

export async function runSession(
  page: Page,
  session: Session,
  { seed, edits, minutes, keep }: Options,
): Promise<Report> {
  const { kind, name, title = kind } = session
  const random = rng(seed)
  const pick: Pick = (below) => Math.floor(random() * below)
  const report: Report = { edits: {}, saves: 0, faults: [], memory: [] }
  const began = Date.now()
  const until = began + minutes * 60_000
  let done = 0
  const recent: string[] = []
  const fault = (what: string) => {
    const text = `after ${done} edits: ${what} (last edits: ${recent.slice(-8).join(', ')})`
    report.faults.push(text)
    console.log(`FAULT ${title} seed ${seed} ${text}`)
  }
  // an editor that no longer answers fails the edit, not the whole job's time
  page.setDefaultTimeout(60_000)
  page.on('pageerror', (error) => fault(`uncaught ${error.stack ?? error.message}`))
  page.on('crash', () => fault('the page crashed'))

  const alike = session.alike ?? ((a, b) => a === b)
  const open = async (as: string, bytes: Uint8Array) => {
    await dropFile(page, as, bytes, '')
    const root = await editor(page, kind)
    await session.ready?.(page, root)
    return root
  }
  /** what is shown once it no longer changes */
  const shown = async (root: EditorRoot) => {
    let last = ''
    let same = 0
    await expect
      .poll(
        async () => {
          const now = await session.shows(page, root)
          same = now === last ? same + 1 : 0
          last = now
          return same
        },
        { intervals: [300], timeout: READING },
      )
      .toBeGreaterThan(1)
    return last
  }
  const compare = async (what: string, root: EditorRoot, expected: string) => {
    let now = ''
    try {
      await expect
        .poll(async () => alike((now = await session.shows(page, root)), expected), {
          timeout: READING,
        })
        .toBe(true)
      return true
    } catch {
      fault(`${what}: ${difference(expected, now)}`)
      return false
    }
  }
  const cdp = await page.context().newCDPSession(page)
  const measure = async (root: EditorRoot) =>
    report.memory.push({ edits: done, ...(await memory(cdp)), length: (await shown(root)).length })

  const bag = Object.entries(session.edits).flatMap(([edit, [weight]]) =>
    Array.from({ length: weight }, () => edit),
  )
  const edit = async (root: EditorRoot) => {
    const what = bag[pick(bag.length)]!
    recent.push(what)
    await session.edits[what]![1]({ page, root, pick })
    report.edits[what] = (report.edits[what] ?? 0) + 1
    done++
    if (done % 100 === 0)
      console.log(`${title}: ${done} edits, ${Math.round((Date.now() - began) / 1000)} s`)
  }

  const root = await open(name, await session.bytes())
  const start = await shown(root)

  // within the history: undo to the start gives the start, redo gives the edits back
  for (let i = 0; i < (session.undoable ?? 40); i++) await edit(root)
  const edited = await shown(root)
  await press(undoButton(root))
  await compare('undo to the start', root, start)
  await press(redoButton(root))
  await compare('redo to the end', root, edited)
  await measure(root)

  /** the file opened in a tab beside this one shows the same */
  const opensAs = async (what: string, file: string, bytes: Uint8Array, expected: string) => {
    const tabs = page.locator('.tab')
    const at = await tabs.evaluateAll((all) =>
      all.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'),
    )
    let same = false
    try {
      same = await compare(what, await open(file, bytes), expected)
    } catch (error) {
      fault(`${what} does not open: ${String(error).slice(0, 300)}`)
    }
    if (!same) keep(file, bytes)
    await closeActive(page)
    await tabs.nth(at).click()
    // the focus stays on the tab, where Delete closes it
    await session.ready?.(page, root)
  }

  const now = () => twelfth(done, edits, Date.now() - began, minutes)
  let checked = 0
  while (done < edits && Date.now() < until && report.faults.length < 5) {
    await edit(root)
    if (done % 40 === 0) {
      const before = await shown(root)
      const back = await press(undoButton(root), 1 + pick(15))
      // to the end: a press while the step before is still being done may do nothing
      const forward = await press(redoButton(root))
      await compare(`${back} presses of Undo and ${forward} of Redo`, root, before)
    }
    if (now() > checked) {
      const before = await shown(root)
      const file = await save(page)
      report.saves++
      const bytes = readFileSync(await file.path())
      await opensAs('the saved file', `${report.saves}-${name}`, bytes, before)
      await compare('the document after a save', root, before)
      await measure(root)
      // after the check: one longer than a twelfth is not followed by the next at once
      checked = now()
    }
  }

  // one more edit, whose recovery copy is another one than those before it
  const copyOf = () => recoveryBytes(page, name)
  const same = (a: Uint8Array | null, b: Uint8Array | null) =>
    !!a && !!b && Buffer.compare(a, b) === 0
  const earlier = await copyOf()
  const before = await shown(root)
  let last = before
  // a chosen edit may change nothing, such as Delete on an empty page; a panel that opens with it
  // can still have the page drawn at another zoom
  // (ten were too few once every page was empty)
  for (let i = 0; i < 100 && alike(last, before); i++) {
    await edit(root)
    last = await shown(root)
  }
  let copy = earlier
  let unchanged = 0
  try {
    await expect
      .poll(
        async () => {
          const now = await copyOf()
          unchanged = same(now, copy) && !same(now, earlier) ? unchanged + 1 : 0
          copy = now
          return unchanged
        },
        { timeout: 120_000, intervals: [5000] },
      )
      // a capture may follow within 15 s of the last edit (docs/spec/quality.md, Recovery copies)
      .toBeGreaterThan(2)
    await opensAs('the recovery copy', `recovery-${name}`, copy!, last)
  } catch {
    fault(`no recovery copy of the last edit, which changed: ${difference(before, last)}`)
  }
  await measure(root)
  return report
}

async function memory(cdp: CDPSession) {
  await cdp.send('HeapProfiler.enable')
  // the second collection takes what the first one's finalizers let go
  for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
  return { mb: Math.round(usedSize / 1e4) / 100, nodes, listeners: jsEventListeners }
}

function difference(expected: string, now: string): string {
  let at = 0
  while (at < expected.length && expected[at] === now[at]) at++
  const near = (text: string) => JSON.stringify(text.slice(Math.max(0, at - 60), at + 120))
  return `from character ${at} of ${expected.length} (now ${now.length}): expected ${near(expected)}, shown ${near(now)}`
}
