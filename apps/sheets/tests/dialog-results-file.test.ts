// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Dialog actions that need an opened file (ribbon-ops-harness.ts): Name Manager,
// Allow Edit Ranges, Insert Equation and Insert Icons, and the Find All row jump. Each
// test runs the action the dialog's OK runs in the App (app/chrome-actions.ts) and checks
// the workbook, the journal the save writes from, and Undo where the action is undoable.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { namesProtection } from '../src/renderer/app/names-protection'
import {
  handleInsertPicture,
  handleInsertScreenshot,
  handleInsertEquation,
  handleInsertIcon,
} from '../src/renderer/visual-actions'
import { toSaveVisualAdds } from '../src/renderer/edit-journal-visuals'
import { selectWorkbookRange } from '../src/renderer/ai/workbook-search'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
const fixture = () => {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  return f
}
afterEach(() => {
  vi.unstubAllGlobals()
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
type Fixture = ReturnType<typeof fixture>

/** The App's names-and-protection controller over the fixture's refs. */
const controller = (f: Fixture) => {
  const messages: string[] = []
  const pending: number[] = []
  const api = namesProtection({
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    setMessage: (message) => void messages.push(String(message)),
    setPendingEdits: (count) => void pending.push(count),
  })
  return { ...api, messages, pending }
}

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('Name Manager', () => {
  it('Add, Edit and Delete change the workbook names and mark them for the save', () => {
    const f = fixture()
    const names = controller(f)
    expect(
      names.handleDefinedNameAction({ kind: 'add', name: 'Tax', ref: '=Data!$A$1', sheetId: null }),
    ).toBeNull()
    expect(f.workbook.getDefinedName('Tax')?.getFormulaOrRefString()).toBe('Data!$A$1')
    expect(f.state.editJournal.definedNames.dirty).toBe(true)
    expect(names.definedNameRows().names).toEqual([
      expect.objectContaining({ name: 'Tax', ref: 'Data!$A$1', scopeSheetId: null }),
    ])

    expect(
      names.handleDefinedNameAction({
        kind: 'update',
        originalName: 'Tax',
        scopeSheetId: null,
        name: 'VAT',
        ref: 'Data!$B$2',
      }),
    ).toBeNull()
    expect(f.workbook.getDefinedName('Tax')).toBeNull()
    expect(f.workbook.getDefinedName('VAT')?.getFormulaOrRefString()).toBe('Data!$B$2')

    expect(
      names.handleDefinedNameAction({ kind: 'remove', name: 'VAT', scopeSheetId: null }),
    ).toBeNull()
    expect(f.workbook.getDefinedNames()).toEqual([])
  })

  it('an Update that changes nothing leaves the workbook as it was', () => {
    const f = fixture()
    const names = controller(f)
    names.handleDefinedNameAction({ kind: 'add', name: 'Tax', ref: '=Data!$A$1', sheetId: null })
    f.state.editJournal.definedNames.dirty = false
    const update = (ref: string) =>
      names.handleDefinedNameAction({
        kind: 'update',
        originalName: 'Tax',
        scopeSheetId: null,
        name: 'Tax',
        ref,
      })
    expect(update('Data!$A$1')).toBeNull()
    expect(update('=Data!$A$1')).toBeNull()
    expect(f.state.editJournal.definedNames.dirty).toBe(false)
    expect(update('Data!$A$2')).toBeNull()
    expect(f.state.editJournal.definedNames.dirty).toBe(true)
  })

  it('a formula its pieces of 255 characters take past 8,192 is refused', () => {
    const f = fixture()
    const add = (length: number) =>
      controller(f).handleDefinedNameAction({
        kind: 'add',
        name: 'Long',
        ref: `="${'x'.repeat(length)}"`,
        sheetId: null,
      })
    expect(add(8_150)).toMatch(/8,192/)
    expect(add(8_000)).toBeNull()
    expect(f.workbook.getDefinedNames()).toHaveLength(1)
  })

  it('a sheet-scoped name is listed with its sheet and editing a gone name is refused', () => {
    const f = fixture()
    const names = controller(f)
    names.handleDefinedNameAction({ kind: 'add', name: 'Local', ref: 'Data!$C$3', sheetId: 'data' })
    expect(names.definedNameRows().names).toEqual([
      expect.objectContaining({ name: 'Local', scopeSheetId: 'data', scopeLabel: 'Data' }),
    ])
    expect(
      names.handleDefinedNameAction({ kind: 'remove', name: 'Local', scopeSheetId: null }),
    ).not.toBeNull()
    expect(f.workbook.getDefinedNames()).toHaveLength(1)
  })
})

describe('Allow Edit Ranges', () => {
  it('OK replaces the sheet ranges and marks them for the save', () => {
    const f = fixture()
    // the sheet's file-side ranges are indexed (none yet)
    f.state.sheetProtectedRanges.set('data', [])
    const ranges = controller(f)
    f.select('A1')
    expect(ranges.protectedRangesSnapshot()).toEqual({ ranges: [], error: null })
    expect(
      ranges.applyProtectedRanges([
        { name: 'Inputs', sqref: 'B2:B9' },
        { name: 'Notes', sqref: 'D1' },
      ]),
    ).toBeNull()
    expect(ranges.protectedRangesSnapshot().ranges).toEqual([
      { name: 'Inputs', sqref: 'B2:B9', hasPassword: false },
      { name: 'Notes', sqref: 'D1', hasPassword: false },
    ])
    expect(f.state.editJournal.protectedRangesDirty.has('data')).toBe(true)
    expect(ranges.pending.at(-1)).toBeGreaterThan(0)
    // emptying the list removes them
    expect(ranges.applyProtectedRanges([])).toBeNull()
    expect(ranges.protectedRangesSnapshot().ranges).toEqual([])
  })

  it('refuses to rewrite ranges that carry a password, and before the sheet is indexed', () => {
    const f = fixture()
    const ranges = controller(f)
    f.select('A1')
    expect(ranges.applyProtectedRanges([{ name: 'A', sqref: 'A1' }])).not.toBeNull()
    expect(f.state.editJournal.protectedRangesDirty.size).toBe(0)
    f.state.sheetProtectedRanges.set('data', [{ name: 'Locked', sqref: 'A1', hasPassword: true }])
    expect(ranges.applyProtectedRanges([{ name: 'A', sqref: 'A1' }])).not.toBeNull()
    expect(ranges.protectedRangesSnapshot().ranges).toEqual([
      { name: 'Locked', sqref: 'A1', hasPassword: true },
    ])
    expect(f.state.editJournal.protectedRangesDirty.size).toBe(0)
  })
})

it('a pasted picture keeps its sheet and cell while decoding', async () => {
  const f = fixture()
  f.select('B5')
  const image = new Image()
  vi.stubGlobal(
    'Image',
    vi.fn(function () {
      return image
    }),
  )
  handleInsertPicture(
    f.ribbon.visualContext(),
    new File(['pixels'], 'p.png', { type: 'image/png' }),
  )
  // what cuts the camera data loads first
  await vi.waitFor(() => expect(image.src).toContain('data:image/png'), { timeout: 10_000 })
  f.select('A1', 'total')
  image.dispatchEvent(new Event('load'))
  await Promise.resolve()
  expect(toSaveVisualAdds(f.state.editJournal)[0]).toMatchObject({
    sheetId: 'data',
    anchor: { fromRow: 4, fromColumn: 1 },
  })
})

it('a screenshot keeps the cell chosen before capture', async () => {
  const f = fixture()
  f.select('C3')
  vi.stubGlobal('desktopApi', {
    captureScreenSource: async () => ({
      mediaType: 'image/png',
      base64: PNG.split(',')[1],
      width: 1,
      height: 1,
    }),
  })
  const shot = handleInsertScreenshot(f.ribbon.visualContext())
  f.select('A1', 'total')
  await shot
  expect(toSaveVisualAdds(f.state.editJournal)[0]).toMatchObject({
    sheetId: 'data',
    anchor: { fromRow: 2, fromColumn: 2 },
  })
})

describe('Insert Equation and Insert Icons', () => {
  it('Insert Equation adds a picture at the active cell for the save, and undo removes it', async () => {
    const f = fixture()
    f.select('C3')
    handleInsertEquation(f.ribbon.visualContext(), PNG, 120, 40)
    await settle()
    const adds = toSaveVisualAdds(f.state.editJournal)
    expect(adds).toHaveLength(1)
    // what the save writes: the PNG bytes anchored at C3
    expect(adds[0]).toMatchObject({
      sheetId: 'data',
      image: { mediaType: 'image/png', base64: PNG.split(',')[1] },
      anchor: { fromRow: 2, fromColumn: 2 },
    })
    expect(f.state.editJournal.visualAdds[0]?.name).toBe('Equation.png')
    await f.runtime.univerAPI.undo()
    await settle()
    expect(toSaveVisualAdds(f.state.editJournal)).toEqual([])
  })

  it('Insert Icons adds the icon picture, named after the icon, at the active cell', async () => {
    const f = fixture()
    f.select('B5')
    handleInsertIcon(f.ribbon.visualContext(), PNG, 64, 'Light bulb')
    await settle()
    expect(toSaveVisualAdds(f.state.editJournal)).toEqual([
      expect.objectContaining({
        image: { mediaType: 'image/png', base64: PNG.split(',')[1] },
        anchor: expect.objectContaining({ fromRow: 4, fromColumn: 1 }),
      }),
    ])
    expect(f.state.editJournal.visualAdds[0]?.name).toBe('Light-bulb.png')
  })
})

describe('Find All result rows', () => {
  it('jumping to a result activates its sheet and selects its cell', async () => {
    const f = fixture()
    f.select('A1', 'data')
    const outcome = await selectWorkbookRange(
      {
        univerRef: f.refs.univerRef,
        lazyWorkbookRef: f.refs.lazyWorkbookRef,
        adapterRef: { current: null as never },
      },
      'total',
      { startRow: 3, endRow: 3, startColumn: 2, endColumn: 2 },
      () => {},
    )
    expect(outcome).toMatchObject({ ok: true, sheetName: 'Total' })
    expect(f.workbook.getActiveSheet().getSheetId()).toBe('total')
    expect(f.workbook.getActiveRange()!.getA1Notation()).toBe('C4')
  })
})
