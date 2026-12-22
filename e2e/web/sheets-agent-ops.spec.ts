// SPDX-License-Identifier: Apache-2.0
// The Sheets editor operations a mocked AI run applies through propose_operations
// survive Save As and reopening (docs/spec/sheets-agent.md, Editor operations). The
// edit journal is the save payload: an op whose changes it misses would look right on
// screen and be gone from the file. The provider is mocked: no request leaves the machine.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

test.use({ serviceWorkers: 'block' })

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/** A formula carries its cached result, as Excel writes it. */
type Cell = string | number | { f: string; v: number }
const SHEETS: Record<string, Cell[][]> = {
  Paste: [
    [1, { f: 'A1*10', v: 10 }],
    ['x', 5],
  ],
  Dup: [
    ['Name', 'Qty'],
    ['Ann', 1],
    ['ann', 1],
    ['Bob', 2],
    ['Cy', 3],
    ['Di', 4],
  ],
  Split: [['a,b,c'], ['d,e']],
  Shift: [['a', 'b', 'c']],
  Sub: [
    ['Region', 'Sales'],
    ['East', 1],
    ['East', 2],
    ['West', 4],
  ],
}

function cellXml(ref: string, value: Cell): string {
  if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`
  if (typeof value === 'string') return `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`
  return `<c r="${ref}"><f>${value.f}</f><v>${value.v}</v></c>`
}

async function workbook(sheets: Record<string, Cell[][]> = SHEETS): Promise<Buffer> {
  const names = Object.keys(sheets)
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/>` +
      names
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${PART}.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>` +
      names
        .map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('') +
      '</sheets></workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      names
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join('') +
      '</Relationships>',
  )
  names.forEach((name, i) => {
    const rows = sheets[name]!.map(
      (cells, r) =>
        `<row r="${r + 1}">${cells
          .map((value, c) => cellXml(`${String.fromCharCode(65 + c)}${r + 1}`, value))
          .join('')}</row>`,
    ).join('')
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`,
    )
  })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

type Debug = Window & {
  __gladofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): {
        getSheets(): {
          getSheetId(): string
          getSheetName(): string
          getTabColor(): string | undefined
          getRange(a1: string): { getValue(): unknown; getFormula(): string }
        }[]
      }
    }
  }
}

/** Sheet name → Univer sheet id of the open workbook. */
const sheetIds = (frame: FrameLocator) =>
  frame
    .locator('body')
    .evaluate(() =>
      Object.fromEntries(
        ((window as Debug).__gladofficeDebug?.univerAPI?.getActiveWorkbook().getSheets() ?? []).map(
          (sheet) => [sheet.getSheetName(), sheet.getSheetId()],
        ),
      ),
    )

/** A cell of a named sheet: its value, or `=formula` for a formula cell. */
const cellOf = (frame: FrameLocator, sheet: string, a1: string) =>
  frame.locator('body').evaluate(
    (_, [name, at]) => {
      const target = (window as Debug).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getSheets()
        .find((candidate) => candidate.getSheetName() === name)
      const range = target?.getRange(at!)
      return range?.getFormula() || (range?.getValue() ?? null)
    },
    [sheet, a1],
  )

const dock = (page: Page) => page.locator('#agent-dock')

// docs/spec/agent-editors.md, A document still opening
test('a message sent while a workbook opens is answered over the workbook', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('opening.xlsx')
  await writeFile(path, await workbook({ Quarterly: [['Region', 'Sales']] }))
  await fallbackFileApis(page)
  // The editor shows once its engine has read the file's outline, and is open once the first
  // cells are in: the engine is asked for those only when the test says so.
  await page.addInitScript(() => {
    let held: (() => void)[] | undefined = []
    const Native = window.Worker
    window.Worker = class extends Native {
      override postMessage(message: unknown, transfer?: unknown) {
        const send = () => super.postMessage(message, transfer as Transferable[])
        if (held && (message as { command?: string } | null)?.command === 'readRange')
          held.push(send)
        else send()
      }
    }
    Object.assign(window, {
      __heldReads: () => held?.length ?? 0,
      __readCells: () => {
        const sends = held ?? []
        held = undefined
        for (const send of sends) send()
      },
    })
  })
  await page.goto('/')
  await configureProvider(page)
  const requests = await mockMessages(page, [textReply('One sheet.')])
  await openFile(page, path)
  const frame = page.frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind="sheets"]')
  const app = frame.locator('main.app-shell')
  // the first cells are asked for, and the grid is still a placeholder
  await expect
    .poll(() => app.evaluate(() => (window as unknown as { __heldReads(): number }).__heldReads()))
    .toBeGreaterThan(0)
  await page.locator('#ai-button').click()
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('What is in this file?')
  await composer.press('Enter')
  // without the wait the workbook counts as open here, and the message goes out
  await expect(
    dock(page).locator('.status').filter({ hasText: 'Preparing your request…' }),
  ).toBeVisible()
  await expect(app).toHaveAttribute('aria-busy', 'true')
  expect(requests).toHaveLength(0)
  await app.evaluate(() => (window as unknown as { __readCells(): void }).__readCells())
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('One sheet.')
  expect(requests[0]).toContain('Quarterly')
})

test('editor operations an AI run applies survive Save As and reopening', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('agent-ops.xlsx')
  await writeFile(path, await workbook())
  await fallbackFileApis(page)
  await page.goto('/')
  await configureProvider(page)
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await expect.poll(() => sheetIds(frame)).toHaveProperty('Sub')
  const id = await sheetIds(frame)
  const requests = await mockMessages(page, [
    toolReply('propose_operations', {
      summary: 'Paste, clean and outline',
      operations: [
        {
          op: 'copyRange',
          sheetId: id.Paste,
          source: 'A1:B2',
          target: 'D1',
          paste: 'values',
        },
        { op: 'copyRange', sheetId: id.Paste, source: 'A1:B2', target: 'G1', transpose: true },
        { op: 'removeDuplicates', sheetId: id.Dup, range: 'A1:B6', hasHeader: true },
        { op: 'textToColumns', sheetId: id.Split, range: 'A1:A2', delimiter: 'comma' },
        { op: 'groupRows', sheetId: id.Dup, row: 2, count: 2 },
        { op: 'protectWorkbook', protected: true },
        { op: 'setTabColor', sheetId: id.Shift, color: '#FF0000' },
        { op: 'applyCellStyle', sheetId: id.Split, range: 'A1', style: 'good' },
        {
          op: 'setAllowEditRanges',
          sheetId: id.Paste,
          ranges: [{ name: 'Inputs', range: 'A1:B2' }],
        },
      ],
    }),
    toolReply('propose_operations', {
      summary: 'Insert a cell',
      operations: [{ op: 'insertCells', sheetId: id.Shift, range: 'B1', shift: 'right' }],
    }),
    toolReply('propose_operations', {
      summary: 'Subtotals',
      operations: [
        {
          op: 'subtotal',
          sheetId: id.Sub,
          range: 'A1:B4',
          groupBy: 'A',
          columns: ['B'],
          function: 'sum',
        },
      ],
    }),
    textReply('Done.'),
  ])
  await page.locator('#ai-button').click()
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Tidy up this workbook.')
  await composer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('Done.')
  // every batch applied (a rejected one would answer "Rejected" or "Apply failed")
  expect(requests).toHaveLength(4)
  for (const body of requests.slice(1)) {
    expect(body).toContain('Auto-applied')
    expect(body).not.toMatch(/Rejected|Apply failed/)
  }

  const expected: [string, string, unknown][] = [
    ['Paste', 'E1', 10],
    ['Paste', 'H1', 'x'],
    ['Paste', 'G2', '=F2*10'],
    ['Dup', 'A3', 'Bob'],
    ['Dup', 'A6', null],
    ['Split', 'C1', 'c'],
    ['Split', 'B2', 'e'],
    ['Shift', 'B1', null],
    ['Shift', 'D1', 'c'],
    ['Sub', 'A4', 'East Total'],
    ['Sub', 'B4', '=SUBTOTAL(9,$B$2:$B$3)'],
    ['Sub', 'A7', 'Grand Total'],
  ]
  for (const [sheet, a1, value] of expected)
    await expect.poll(() => cellOf(frame, sheet, a1), { message: `${sheet}!${a1}` }).toBe(value)

  const saved = await saveDownload(page, testInfo, 'agent-ops-saved.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(await zip.file('xl/workbook.xml')!.async('string')).toMatch(
    /<workbookProtection[^>]*lockStructure="1"/,
  )
  const dup = await zip.file('xl/worksheets/sheet2.xml')!.async('string')
  expect(dup).toMatch(/<row r="2"[^>]*outlineLevel="1"/)
  expect(await zip.file('xl/worksheets/sheet4.xml')!.async('string')).toMatch(
    /<sheetPr\b[^>]*>\s*<tabColor rgb="FFFF0000"\/>/,
  )
  expect(await zip.file('xl/styles.xml')!.async('string')).toContain('C6EFCE')
  expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toMatch(
    /<protectedRange\b[^>]*name="Inputs"/,
  )

  // Reopen the saved file: everything the run did is in it.
  await openFile(page, saved.path)
  await editor(page, 'sheets')
  const reopened = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
  await expect.poll(() => sheetIds(reopened)).toHaveProperty('Sub')
  for (const [sheet, a1, value] of expected)
    await expect
      .poll(() => cellOf(reopened, sheet, a1), { message: `reopened ${sheet}!${a1}` })
      .toBe(value)
  const shiftTab = await reopened.locator('body').evaluate(
    () =>
      (window as Debug).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getSheets()
        .find((sheet) => sheet.getSheetName() === 'Shift')
        ?.getTabColor() ?? null,
  )
  expect(String(shiftTab).toUpperCase()).toContain('FF0000')
})

test('an AI run edits a saved pivot table and the new layout survives reopening', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('agent-pivot.xlsx')
  await writeFile(
    path,
    await workbook({
      Data: [
        ['Region', 'Rep', 'Sales'],
        ['East', 'Ann', 1],
        ['East', 'Bob', 2],
        ['West', 'Ann', 4],
        ['West', 'Cy', 8],
      ],
      Report: [],
    }),
  )
  await fallbackFileApis(page)
  await page.goto('/')
  await configureProvider(page)
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect.poll(() => sheetIds(frame)).toHaveProperty('Report')
  const first = await sheetIds(frame)
  const requests = await mockMessages(page, [
    toolReply('propose_operations', {
      summary: 'Sales by region',
      operations: [
        {
          op: 'addPivot',
          sheetId: first.Data,
          sourceRange: 'A1:C5',
          targetSheetId: first.Report,
          targetCell: 'A1',
          rowFields: 'Region',
          values: [{ field: 'Sales', agg: 'sum' }],
        },
      ],
    }),
    textReply('Pivot added.'),
  ])
  await page.locator('#ai-button').click()
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Summarize sales by region.')
  await composer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('Pivot added.')
  expect(requests[1]).toContain('Auto-applied')
  const saved = await saveDownload(page, testInfo, 'agent-pivot-saved.xlsx')

  // The saved pivot is now a file pivot: edit its layout in the reopened file.
  await page.unroute('https://api.anthropic.com/v1/messages')
  await openFile(page, saved.path)
  await editor(page, 'sheets')
  const reopened = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
  await expect.poll(() => cellOf(reopened, 'Report', 'A2')).toBe('East')
  const second = await sheetIds(reopened)
  const edits = await mockMessages(page, [
    toolReply('propose_operations', {
      summary: 'Max sales by rep',
      operations: [
        {
          op: 'editPivot',
          sheetId: second.Report,
          cell: 'B2',
          rowFields: ['Rep'],
          values: [{ field: 'Sales', agg: 'max' }],
        },
      ],
    }),
    textReply('Pivot edited.'),
  ])
  if (!(await dock(page).isVisible())) await page.locator('#ai-button').click()
  const reopenedComposer = dock(page).getByRole('textbox', { name: 'Your message' })
  await reopenedComposer.fill('Show the best sale per rep instead.')
  await reopenedComposer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('Pivot edited.')
  expect(edits[1]).toContain('Auto-applied')
  const layout: [string, unknown][] = [
    ['A2', 'Ann'],
    ['B2', 4],
    ['A4', 'Cy'],
    ['B4', 8],
    ['A5', 'Grand Total'],
  ]
  for (const [a1, value] of layout)
    await expect.poll(() => cellOf(reopened, 'Report', a1), { message: a1 }).toBe(value)

  const edited = await saveDownload(page, testInfo, 'agent-pivot-edited.xlsx')
  const zip = await JSZip.loadAsync(edited.bytes)
  const pivotPart = Object.keys(zip.files).find((name) =>
    /^xl\/pivotTables\/pivotTable\d+\.xml$/.test(name),
  )!
  const pivotXml = await zip.file(pivotPart)!.async('string')
  expect(pivotXml).toMatch(/subtotal="max"/)
  expect(pivotXml).toMatch(/<location ref="A1:B5"/)
  await openFile(page, edited.path)
  await editor(page, 'sheets')
  const final = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
  for (const [a1, value] of layout)
    await expect.poll(() => cellOf(final, 'Report', a1), { message: `reopened ${a1}` }).toBe(value)
})
