// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Insert › Chart video (docs/spec/data-film.md).
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChartVideoDialog from '../src/chrome/dialogs/ChartVideoDialog.svelte'
import type { FilmGrid } from '../src/renderer/chart-film-file'
import { agentFilm } from '../src/renderer/chart-video'
import { linkHost } from '../src/renderer/link-host'
import { readSheetRangeMapped } from '../src/renderer/univer-sync/sidecar-read'
import { click, mountChromePart } from './chrome-harness'
import { parityWorkbook } from './parity-workbook'

vi.mock('../src/renderer/univer-sync/sidecar-read', async (original) => ({
  ...(await original<object>()),
  readSheetRangeMapped: vi.fn(),
}))

const values = [
  ['City', '2021', '2022', '2023'],
  ['Lisbon', 4, 2, 5],
  ['Porto', 1, null, 3],
  ['Faro', 2, 3, 3],
  ['Braga', 1, 1, 2],
]
const grid = (rows: FilmGrid['values'] = values): FilmGrid => ({
  values: rows,
  formats: rows.map((row) => row.map(() => 'General')),
  date1904: false,
})
// the shell's part draws the film (apps/web/tests/chart-film.test.ts)
const chartFilm = vi.fn<NonNullable<EditorContext['chartFilm']>>(async () => new Uint8Array([1]))
beforeEach(() => {
  linkHost.chartFilm = chartFilm
})
afterEach(() => {
  chartFilm.mockClear()
  delete linkHost.openNew
  delete linkHost.chartFilm
})

it('the dialog makes a film and opens it', async () => {
  const opened: OfficeFile[] = []
  linkHost.openNew = (file) => void opened.push(file)
  const mounted = mountChromePart(ChartVideoDialog, { grid: grid() }, {})
  try {
    const { target } = mounted
    // what it fills in is said
    expect(target.querySelector('[data-notice="gaps"]')!.textContent).toContain('1')
    const title = target.querySelector<HTMLInputElement>('input[name="title"]')!
    title.value = 'Stays: 2021/23'
    title.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click(target.querySelector('.gladoffice-dialog-primary')!)
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    expect(opened[0]!.name).toBe('Stays_ 2021_23.glad')
    expect(opened[0]!.bytes).toEqual(new Uint8Array([1]))
    const [table, options] = chartFilm.mock.calls[0]!
    expect(table).toMatchObject({ names: ['Lisbon', 'Porto', 'Faro', 'Braga'] })
    expect(options).toMatchObject({ kind: 'race', title: 'Stays: 2021/23', portrait: false })
  } finally {
    mounted.destroy()
  }
})

it('the dialog says why there is no film', () => {
  const mounted = mountChromePart(
    ChartVideoDialog,
    {
      grid: grid([
        ['City', '2023'],
        ['Lisbon', 5],
      ]),
    },
    {},
  )
  try {
    const { target } = mounted
    const pick = (label: string, value: string) => {
      click(target.querySelector(`[role="combobox"][aria-label^="${label}: "]`)!)
      flushSync()
      click(document.querySelector(`[role="option"][data-value="${value}"]`)!)
      flushSync()
    }
    pick('Chart', 'race')
    expect(target.querySelector('[data-problem="no-names"]')).not.toBeNull()
    expect(target.querySelector('.gladoffice-dialog-primary')!.hasAttribute('disabled')).toBe(true)
  } finally {
    mounted.destroy()
  }
})

it('the assistant makes a film', async () => {
  const cells = Object.fromEntries(
    values.map((row, r) => [r, Object.fromEntries(row.map((v, c) => [c, { v }]))]),
  )
  const book = parityWorkbook(cells, true)
  const sheetId = book.sheet.getSheetId()
  const make = (input: Record<string, unknown>) =>
    agentFilm(book.state, book.runtime, sheetId, input)
  const made = await make({ range: 'A1:D5', kind: 'columns', title: 'Stays', portrait: true })
  if (typeof made === 'string') throw new Error(made)
  expect(made.file.name).toBe('Stays.glad')
  expect(made.output).toContain('4 names, 3 points in time')
  expect(made.output).toContain('bridged')
  expect(chartFilm.mock.calls[0]![1]).toMatchObject({ kind: 'columns', portrait: true })
  expect(await make({})).toContain('range is required')
  expect(await make({ range: 'A1:A5' })).toContain('no table')
  expect(await make({ range: 'A1:D5', kind: 'pie' })).toContain('race, columns, line, ring')
})

it('cells still to be loaded keep their number format', async () => {
  const book = parityWorkbook({}, true)
  const sheetId = book.sheet.getSheetId()
  const cells = [
    ['Team', 'Share'],
    ['A', 0.25],
    ['B', 0.5],
  ].flatMap((row, r) =>
    row.map((value, column) => ({ row: r, column, value, styleIndex: r && column })),
  )
  vi.mocked(readSheetRangeMapped).mockResolvedValue({
    raw: { indexingComplete: true },
    indexedThroughScreen: 99,
    screen: { cells },
  } as unknown as Awaited<ReturnType<typeof readSheetRangeMapped>>)
  Object.assign(book.state, { formulaMode: false })
  Object.assign(book.state.file, {
    sheets: [{ id: sheetId, name: 'Sheet1', rowCount: 100, columnCount: 10 }],
    styles: [{}, { numberFormat: '0%' }],
  })
  const made = await agentFilm(book.state, book.runtime, sheetId, { range: 'A1:B3', kind: 'race' })
  if (typeof made === 'string') throw new Error(made)
  expect(chartFilm.mock.calls[0]![0].unit).toMatchObject({ percent: true })
})
