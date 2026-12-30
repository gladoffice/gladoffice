// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Objects set not to size with their cells (`editAs` oneCell or absolute), on the real grid:
// their size on screen and on paper (docs/spec/editors/spreadsheet.md, Hidden rows and columns).
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { FUniver } from '@univerjs/core/lib/facade'
import { act, createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shiftVisualForStructuralOp } from '../src/renderer/edit-journal'
import { sheetPrintPayload } from '../src/renderer/page-layout-actions'
import { EMU_PER_PIXEL, installedVisualFrames } from '../src/renderer/visual-state'
import { keptAnchor } from '../src/renderer/workbook-visuals/editable-frame'
import { installWorkbookVisuals } from '../src/renderer/workbook-visuals/install'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

type Anchor = WorkbookVisualObject['anchor']

const opened: { dispose(): void }[] = []
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1 } as DOMRect)
  document.body.innerHTML = '<div data-print-visual="v1"><i>picture</i></div>'
})
afterEach(() => {
  opened.splice(0).forEach((one) => one.dispose())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** A picture from B2 to D6: columns B and C of 100px, rows 2 to 5 of 20px. */
const over: Anchor = {
  fromRow: 1,
  fromColumn: 1,
  fromRowOffset: 0,
  fromColumnOffset: 0,
  toRow: 5,
  toColumn: 3,
  toRowOffset: 0,
  toColumnOffset: 0,
  explicitTo: true,
  editAs: 'oneCell',
}

async function open(
  anchor: Anchor,
  hide: (sheet: ReturnType<Fixture['sheet']>) => void = () => {},
) {
  const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsFilterPlugin))
  opened.push(f)
  const { runtime, state } = f
  const sheet = f.sheet()
  sheet.setRowHeightsForced(0, 40, 20)
  sheet.setColumnWidths(0, 10, 100)
  hide(sheet)
  await settle()
  let view: ComponentType = () => null
  Object.assign(sheet.constructor.prototype, { addFloatDomToRange: () => null })
  Object.assign(runtime.univerAPI, {
    registerComponent: (_key: string, component: ComponentType) => {
      view = component
      return { dispose() {} }
    },
  })
  const visual = {
    id: 'v1',
    sheetId: 'data',
    kind: 'image',
    mediaDataUrl: 'data:image/png;base64,AA==',
    mediaType: 'image/png',
    drawingPath: 'xl/drawings/drawing1.xml',
    drawingIndex: 0,
    // its own object, as each opened file has
    anchor: { ...anchor },
  } as WorkbookVisualObject
  const file = { sessionId: 'test' as never, visuals: [visual] }
  Object.assign(state.file, { visuals: file.visuals })
  const edits: Anchor[] = []
  const frameSizes: unknown[] = []
  const onEdit = (_id: string, changes: { anchor?: Anchor | undefined; frameSize?: object }) => {
    if (changes.anchor) edits.push(changes.anchor)
    frameSizes.push(changes.frameSize)
  }
  const install = (rowsLoaded?: () => boolean) =>
    void installWorkbookVisuals(runtime, file, 'data', undefined, { onEdit }, rowsLoaded)
  const frame = () => installedVisualFrames('data')[0]!
  /** The size after another install, as a scroll or a sheet switch makes one. */
  const size = () => {
    install()
    return [frame().width, frame().height]
  }
  const printed = async () => {
    const { html } = await sheetPrintPayload({ requestVisualInstall: install }, sheet, state)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const { top, width, height } = doc.querySelector<HTMLElement>('.pv')!.style
    return [top, width, height, doc.querySelectorAll('col').length]
  }
  /** Drags the picture, or its handle at `corner`, and gives the anchor the save writes. */
  const drag = async (dx: number, dy: number, corner?: string): Promise<Anchor> => {
    install()
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    await act(async () => root.render(createElement(view)))
    const box = host.querySelector<HTMLElement>('.shape-editable')!
    Object.assign(box, { setPointerCapture() {}, releasePointerCapture() {} })
    // jsdom lays nothing out, and a corner scales the picture by the size it has on screen
    Object.defineProperties(box, { offsetWidth: { value: 200 }, offsetHeight: { value: 80 } })
    const send = (type: string, clientX: number, clientY: number, target: Element = box) =>
      act(async () => {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY }))
      })
    if (corner) await send('pointerdown', 0, 0, host.querySelector(`[data-corner="${corner}"]`)!)
    else await send('pointerdown', 0, 0)
    await send('pointermove', dx, dy)
    await send('pointerup', dx, dy)
    await act(async () => root.unmount())
    host.remove()
    return edits.at(-1)!
  }
  return { ...f, sheet, visual, file, install, size, printed, drag, frameSizes }
}
type Fixture = ReturnType<typeof ribbonOpsFixture>

it('a group prints its contents without a missing visual warning', async () => {
  const f = await open(over)
  f.file.visuals.push({ ...f.visual, id: 'group', kind: 'group' })
  const payload = await sheetPrintPayload({ requestVisualInstall: f.install }, f.sheet, f.state)
  expect(payload.html).toContain('picture')
  expect(payload.visualsMissing).toBeFalsy()
})

it('a picture set not to size with the cells keeps the size it was opened with', async () => {
  for (const editAs of ['oneCell', 'absolute'] as const) {
    const f = await open({ ...over, editAs })
    expect(f.size()).toEqual([200, 80])
    f.sheet.hideRows(1, 2)
    f.sheet.hideColumns(2, 1)
    expect(f.size()).toEqual([200, 80])
    // moved up to the next row that prints, and the paper reaches as far as it does: A, B, D
    expect(await f.printed()).toEqual(['15.75pt', '150pt', '60pt', 3])
    f.sheet.showRows(1, 2)
    f.sheet.setRowHeightsForced(2, 1, 70)
    f.sheet.setColumnWidth(1, 30)
    expect(f.size()).toEqual([200, 80])
  }
})

it('the save leaves the ends of a picture alone while its own still give its size', async () => {
  // the file has the end past its line
  const f = await open({ ...over, toRowOffset: 45 * EMU_PER_PIXEL })
  expect(f.size()).toEqual([200, 100])
  f.sheet.hideRows(20, 2)
  expect(keptAnchor(f.sheet, f.visual.anchor)).toBeNull()
  // a row under it that grew with its text, and a merge or a hidden row elsewhere
  f.sheet.setRowHeightsForced(2, 1, 70)
  const range = { startRow: 20, endRow: 21, startColumn: 0, endColumn: 1 }
  const hidden = (start: number) =>
    ({ kind: 'set-rows-hidden', start, end: start, hidden: true }) as const
  const elsewhere = [{ kind: 'merge-cells', range }, hidden(20)] as const
  expect(keptAnchor(f.sheet, f.visual.anchor, elsewhere)).toBeNull()
  expect(keptAnchor(f.sheet, f.visual.anchor, [...elsewhere, hidden(3)])).not.toBeNull()
})

it('a picture that sizes with the cells is smaller by hidden lines, on the screen as in print', async () => {
  const { editAs: _, ...sizes } = over
  // hidden in the file, before it is first drawn
  const f = await open(sizes, (sheet) => {
    sheet.hideRows(1, 2)
    sheet.hideColumns(2, 1)
  })
  expect(f.size()).toEqual([100, 40])
  expect((await f.printed()).slice(0, 3)).toEqual(['15.75pt', '75pt', '30pt'])
  f.sheet.showRows(1, 2)
  f.sheet.showColumns(2, 1)
  expect(f.size()).toEqual([200, 80])
  f.sheet.hideRows(1, 4)
  f.install()
  expect(installedVisualFrames('data')).toEqual([])
  const { html } = await sheetPrintPayload({ requestVisualInstall: f.install }, f.sheet, f.state)
  expect(html).not.toContain('data-print-visual')
  f.sheet.showRows(1, 4)
  expect(f.size()).toEqual([200, 80])
  // a size the file states is no span of cells
  const stated = await open({
    ...sizes,
    toRow: 1,
    toRowOffset: 80 * EMU_PER_PIXEL,
    explicitTo: false,
  })
  stated.sheet.hideRows(1, 1)
  expect(stated.size()).toEqual([200, 80])
})

it('a turned shape stays where it is when lines under it are hidden', async () => {
  const { editAs: _, ...sizes } = over
  const f = await open({ ...sizes, fromRow: 8, toRow: 12 })
  const [frameWidth, frameHeight] = [200 * EMU_PER_PIXEL, 80 * EMU_PER_PIXEL]
  Object.assign(f.visual, { kind: 'shape', rotation: 90, frameWidth, frameHeight })
  const place = () => {
    f.install()
    const { fromRow, fromColumn, marginX, marginY } = installedVisualFrames('data')[0]!
    return [fromRow, marginY, fromColumn, marginX].map(Math.round)
  }
  const was = place()
  expect(was).toEqual([5, 0, 1, 60])
  f.sheet.hideRows(9, 2)
  f.sheet.hideColumns(2, 1)
  expect(place()).toEqual(was)
})

it('a picture set neither to move nor to size stays where it is on the sheet', async () => {
  const f = await open({ ...over, fromRowOffset: 5 * EMU_PER_PIXEL, editAs: 'absolute' })
  /** Its corner in px from that of the sheet. */
  const place = () => {
    f.install()
    const { fromRow, fromColumn, marginX, marginY, width, height } =
      installedVisualFrames('data')[0]!
    const sheet = f.sheet.getSheet()
    let [left, top] = [marginX, marginY]
    for (let row = 0; row < fromRow; row += 1)
      if (sheet.getRowVisible(row)) top += sheet.getRowHeight(row)
    for (let column = 0; column < fromColumn; column += 1)
      if (sheet.getColVisible(column)) left += sheet.getColumnWidth(column)
    return [left, top, width, height]
  }
  const was = [100, 25, 200, 75]
  expect(place()).toEqual(was)
  f.sheet.setRowHeightsForced(0, 1, 60)
  f.sheet.setColumnWidth(0, 30)
  expect(place()).toEqual(was)
  f.sheet.hideRows(0, 2)
  f.sheet.hideColumns(0, 1)
  expect(place()).toEqual(was)
  expect((await f.printed())[1]).toBe('150pt')
  // the rows it stood on go, and others come before it
  const shift = (op: object) => {
    f.visual.anchor = shiftVisualForStructuralOp(f.visual, 'data', 'Data', op as never).anchor
  }
  shift({ kind: 'insert-rows', index: 0, count: 3 })
  expect(place()).toEqual(was)
  shift({ kind: 'remove-rows', index: 2, count: 8 })
  expect(place()).toEqual(was)
  const written = keptAnchor(f.sheet, f.visual.anchor)!
  expect(written.editAs).toBe('absolute')
  // moved by hand, it stays at its new place
  f.visual.anchor = await f.drag(10, 20)
  expect(place()).toEqual([110, 45, 200, 75])
  f.sheet.showRows(0, 2)
  expect(place()).toEqual([110, 45, 200, 75])
})

it('lines the file hides are no part of the size, as Excel saves the end marker', async () => {
  const hide = (sheet: ReturnType<Fixture['sheet']>) => {
    sheet.hideRows(1, 1)
    sheet.hideColumns(2, 1)
  }
  const f = await open({ ...over, fromRowOffset: 5 * EMU_PER_PIXEL }, hide)
  expect(f.size()).toEqual([100, 60])
  f.sheet.showRows(1, 1)
  f.sheet.showColumns(2, 1)
  expect(f.size()).toEqual([100, 60])
  // a size the file states is no span of cells
  const stated = { toRow: 1, toColumn: 1, toRowOffset: 80 * EMU_PER_PIXEL }
  const g = await open(
    { ...over, ...stated, toColumnOffset: 200 * EMU_PER_PIXEL, explicitTo: false },
    hide,
  )
  expect(g.size()).toEqual([200, 80])
})

it('an absolute anchor stays where it is from the corner of the sheet', async () => {
  const f = await open({
    ...over,
    ...{ fromRow: 0, fromColumn: 0, toRow: 0, toColumn: 0, explicitTo: false, editAs: 'absolute' },
    fromRowOffset: 50 * EMU_PER_PIXEL,
    fromColumnOffset: 250 * EMU_PER_PIXEL,
    toRowOffset: 130 * EMU_PER_PIXEL,
    toColumnOffset: 450 * EMU_PER_PIXEL,
  })
  expect(f.size()).toEqual([200, 80])
  const frame = installedVisualFrames('data')[0]!
  const { fromColumn, marginX, fromRow, marginY, toRow, toColumn } = frame
  expect([fromColumn * 100 + marginX, fromRow * 20 + marginY]).toEqual([250, 50])
  expect([toRow, toColumn]).toEqual([6, 4])
})

it('a filter, its clearing and its Undo leave the size of such a picture', async () => {
  const f = await open(over)
  const api = FUniver.newAPI(f.runtime.univer)
  for (let row = 0; row < 8; row += 1) f.sheet.getRange(row, 0).setValue(`row ${row}`)
  expect(f.size()).toEqual([200, 80])
  const filter = f.sheet.getRange('A1:A8').createFilter()!
  filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['row 7'] } })
  await settle()
  expect(f.sheet.getSheet().getRowVisible(3)).toBe(false)
  expect(f.size()).toEqual([200, 80])
  expect((await f.printed()).slice(1, 3)).toEqual(['150pt', '60pt'])
  await api.undo()
  await settle()
  expect(f.sheet.getSheet().getRowVisible(3)).toBe(true)
  expect(f.size()).toEqual([200, 80])
  filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['row 7'] } })
  await settle()
  expect(f.size()).toEqual([200, 80])
  filter.removeFilterCriteria()
  await settle()
  expect(f.size()).toEqual([200, 80])
})

it('such a picture moved or resized over hidden lines has its size again when opened', async () => {
  const hide = (sheet: ReturnType<Fixture['sheet']>) => {
    sheet.hideRows(2, 2)
    sheet.hideColumns(2, 1)
  }
  for (const { corner, size } of [
    { corner: undefined, size: [200, 80] },
    { corner: 'se', size: [325, 130] },
  ]) {
    const f = await open(over)
    expect(f.size()).toEqual([200, 80])
    hide(f.sheet)
    const moved = await f.drag(30, 50, corner)
    expect(moved.editAs).toBe('oneCell')
    const again = await open(moved, hide)
    expect(again.size()).toEqual(size)
  }
})

it('a resized picture says its size in the file beside its anchor, a moved one keeps it', async () => {
  const f = await open(over)
  const px = (width: number, height: number) => ({
    width: width * EMU_PER_PIXEL,
    height: height * EMU_PER_PIXEL,
  })
  const { width: frameWidth, height: frameHeight } = px(200, 80)
  Object.assign(f.visual, { frameWidth, frameHeight })
  await f.drag(30, 50)
  await f.drag(125, 50, 'se')
  expect(f.frameSizes).toEqual([undefined, px(325, 130)])
})

it('such a picture moved by hand starts at the edge of its first row when that is hidden', async () => {
  const f = await open({
    ...over,
    fromRowOffset: 5 * EMU_PER_PIXEL,
    toRowOffset: 5 * EMU_PER_PIXEL,
  })
  const moved = await f.drag(0, 20)
  expect(moved).toMatchObject({ fromRow: 2, toRow: 6 })
  f.visual.anchor = moved
  expect(f.size()).toEqual([200, 80])
  f.sheet.hideRows(2, 1)
  const written = keptAnchor(f.sheet, moved)!
  expect(written).toMatchObject({ fromRow: 2, fromRowOffset: 0, toRow: 7, toRowOffset: 0 })
  const again = await open(written, (sheet) => sheet.hideRows(2, 1))
  expect(again.size()).toEqual([200, 80])
})

it('the size waits for the rows of a big sheet and goes with the picture when lines are inserted', async () => {
  const f = await open(over)
  f.sheet.setRowHeightsForced(1, 4, 50)
  f.install(() => false)
  expect(installedVisualFrames('data')[0]!.height).toBe(200)
  f.sheet.setRowHeightsForced(1, 4, 20)
  expect(f.size()).toEqual([200, 80])
  // above it, then inside it
  for (const index of [0, 4])
    f.file.visuals[0] = shiftVisualForStructuralOp(f.file.visuals[0]!, 'data', 'Data', {
      kind: 'insert-rows',
      index,
      count: 2,
    } as never)
  expect(f.file.visuals[0]!.anchor).toMatchObject({ fromRow: 3, toRow: 9 })
  expect(f.size()).toEqual([200, 80])
})
