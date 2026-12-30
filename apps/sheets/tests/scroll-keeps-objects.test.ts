// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Which objects an install after a scroll leaves in place (docs/spec/editors/spreadsheet.md,
// Objects while scrolling).
import { afterEach, expect, it, vi } from 'vitest'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import type { InstalledVisual } from '../src/renderer/visual-state'
import { loadWorkbookVisuals } from '../src/renderer/visuals-loader'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const opened: { dispose(): void }[] = []
afterEach(() => opened.splice(0).forEach((one) => one.dispose()))

/** Pictures p0 to p2, over rows 2, 12 and 22 of 20px. */
async function open() {
  const f = ribbonOpsFixture(true)
  opened.push(f)
  const { installWorkbookVisuals } = await loadWorkbookVisuals()
  const sheet = f.sheet()
  sheet.setRowHeightsForced(0, 40, 20)
  await settle()
  const log: string[] = []
  const starts = { row: (row: number) => row * 20 }
  Object.assign(sheet.constructor.prototype, {
    getSkeleton: () => ({
      rowStartY: (row: number) => starts.row(row),
      colStartX: (column: number) => column * 100,
    }),
    addFloatDomToRange: (...[, , , id]: [unknown, unknown, unknown, string]) => {
      log.push(`+${id.slice(-2)}`)
      return { dispose: () => log.push(`-${id.slice(-2)}`) }
    },
  })
  Object.assign(f.runtime.univerAPI, { registerComponent: () => ({ dispose() {} }) })
  const visuals = [1, 11, 21].map((row, n) => ({
    id: `p${n}`,
    sheetId: 'data',
    kind: 'image',
    mediaType: 'image/png',
    anchor: {
      ...{ fromRow: row, fromColumn: 1, fromRowOffset: 0, fromColumnOffset: 0 },
      ...{ toRow: row + 4, toColumn: 3, toRowOffset: 0, toColumnOffset: 0, explicitTo: true },
    },
  })) as unknown as WorkbookVisualObject[]
  let before: InstalledVisual[] = []
  const install = (shown = visuals, sheetId = 'data') => {
    const file = { sessionId: 'test' as never, visuals: shown }
    log.length = 0
    before = installWorkbookVisuals(
      f.runtime,
      file,
      sheetId,
      undefined,
      undefined,
      vi.fn(() => true),
      before,
    )
    return log.join(' ')
  }
  return { install, visuals, starts, all: () => before }
}

it('a scroll leaves every object whose place is the same', async () => {
  const f = await open()
  expect(f.install()).toBe('+p0 +p1 +p2')
  expect(f.install()).toBe('')
  expect(f.all()).toHaveLength(3)
})

it('an object whose lines moved is put in again, with those that lie over it', async () => {
  const f = await open()
  f.install()
  f.starts.row = (row) => row * 20 + (row > 8 ? 30 : 0)
  expect(f.install()).toBe('-p1 -p2 +p1 +p2')
})

it('an object that is gone, or its whole sheet, is taken out', async () => {
  const f = await open()
  f.install()
  expect(f.install(f.visuals.slice(0, 2))).toBe('-p2')
  expect(f.install(f.visuals, 'gone')).toBe('-p0 -p1')
})

it('an object a change has marked is put in again', async () => {
  const f = await open()
  f.install()
  for (const one of f.all()) one.place = undefined
  expect(f.install()).toBe('-p0 -p1 -p2 +p0 +p1 +p2')
})
