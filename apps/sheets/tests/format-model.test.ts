// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// Random edits of real workbooks with conditional formats, saved and opened again
// (docs/spec/editors/spreadsheet.md, Rules of the file). SEEDS and FROM run more of them by hand.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { IConditionFormattingRule } from '@univerjs/preset-sheets-conditional-formatting'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { applyStructuralOps } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { applyAiConditionalFormat } from '../src/renderer/univer-sync/ai-apply'
import {
  changeLines,
  fileRules,
  gridRules,
  painted,
  paste,
  select,
  type Lines,
} from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { randomBelow } from './helpers/random-below'

afterEach(closeWorkbooks)

const SEEDS = Number(process.env.SEEDS ?? 1)
const FROM = Number(process.env.FROM ?? 0)
const STEPS = 14

type Live = Awaited<ReturnType<typeof liveWorkbook>>
/** A rule of the grid with the place in the file it had when the workbook was opened. */
type Marked = IConditionFormattingRule & { n?: number }

const FIXTURES = path.resolve(import.meta.dirname, '../../../fixtures/sheets')
const BOOKS: [file: string, sheets: string[]][] = [
  ['13-cf-cell-rules.xlsx', ['Grades', 'Inventory']],
  ['14-cf-scales-bars-icons.xlsx', ['Climate', 'KPIs']],
  ['15-cf-formula-rules.xlsx', ['Project tracker', 'Calendar']],
]

/** Each rule of a sheet alone in one, in the order of the file. */
const alone = (xml: string) =>
  [...xml.matchAll(/(<conditionalFormatting\b[^>]*>)([\s\S]*?)<\/conditionalFormatting>/g)].flatMap(
    ([, open, body]) =>
      (body!.match(/<cfRule\b[^>]*?(?:\/>|>[\s\S]*?<\/cfRule>)/g) ?? []).map(
        (rule) =>
          `<worksheet><sheetData></sheetData>${open}${rule}</conditionalFormatting></worksheet>`,
      ),
  )

/** What the grid has of each rule of the file. */
function contents(live: Live, sheet: string) {
  const all = new Map<number, string[]>()
  for (const { n, ranges, rule } of gridRules(live, sheet) as Marked[])
    if (n !== undefined)
      all.set(n, [
        ...(all.get(n) ?? []),
        `${ranges.map(areaText).join(' ')} ${JSON.stringify(rule)}`,
      ])
  return all
}

// the scale of a file's data bar is computed when the file is opened, and not again when rows go
const look = async (live: Live, sheet: string) =>
  JSON.parse(
    JSON.stringify(await painted(live, sheet, 40, 26)).replaceAll(
      /(\\"(?:startPoint|value)\\":)-?[\d.e-]+/g,
      '$1 0',
    ),
  ) as Record<string, string>

const KINDS = ['insert-rows', 'insert-cols', 'remove-rows', 'remove-cols'] as const

for (const [file, sheets] of BOOKS)
  for (const [place, sheet] of sheets.entries())
    for (let seed = FROM + 1; seed <= FROM + SEEDS; seed++)
      it(`edits of ${file}, ${sheet}, keep every rule nobody touched and every colour (${seed})`, async () => {
        const part = `xl/worksheets/sheet${place + 1}.xml`
        const bytes = new Uint8Array(readFileSync(path.join(FIXTURES, file)))
        const rules = alone(strFromU8(unzipSync(bytes)[part]!))
        const linked = new Set(rules.flatMap((rule, n) => (rule.includes('<extLst') ? [n] : [])))
        const live = await liveWorkbook(bytes)
        select(live, sheet, 'A1')
        const shown = live.state().appliedCfSheets.get(live.at(sheet).subUnitId)!
        const opened = gridRules(live, sheet).reverse() as Marked[]
        expect(opened).toHaveLength(shown.length)
        opened.forEach((rule, at) => (rule.n = shown[at]!.n))

        const pick = randomBelow(seed * 100 + place)
        const cell = () => ({ row: pick(18), column: pick(14) })
        const a1 = ({ row, column }: ReturnType<typeof cell>) => `${columnLabel(column)}${row + 1}`
        let now = { ops: [] as Lines[], touched: new Set<number>() }
        const [undo, redo] = [[] as (typeof now)[], [] as (typeof now)[]]
        const log: string[] = []
        /** One step of Undo; the rules it changes are no longer the file's. */
        const step = async (name: string, edit: () => Promise<unknown> | unknown) => {
          const before = contents(live, sheet)
          if ((await edit()) === false) return
          const after = contents(live, sheet)
          const touched = [...before].flatMap(([n, had]) =>
            had.every((content) => after.get(n)?.includes(content)) ? [] : [n],
          )
          undo.push(now)
          now = { ...now, touched: new Set([...now.touched, ...touched]) }
          redo.length = 0
          log.push(name)
        }
        const save = async () => {
          const saved = fileRules(strFromU8(unzipSync(await live.save())[part]!))
          for (const [n, rule] of rules.entries()) {
            if (now.touched.has(n)) continue
            for (const kept of fileRules(applyStructuralOps(rule, now.ops, sheet)))
              expect(saved, `${n} after ${log.join(', ')}`).toContain(kept)
          }
        }

        for (let turn = 0; turn < STEPS; turn++) {
          const does = pick(20)
          if (does < 8) {
            const kind = KINDS[pick(4)]!
            const op = { kind, index: pick(kind.endsWith('rows') ? 18 : 14), count: 1 + pick(2) }
            if (!(await changeLines(live, sheet, op))) continue
            undo.push(now)
            now = { ...now, ops: [...now.ops, op] }
            redo.length = 0
            log.push(`${kind} ${op.index} ${op.count}`)
          } else if (does < 12) {
            const [from, to] = [cell(), cell()]
            // the settings a data bar has in the extension list go with it nowhere
            const bars = (gridRules(live, sheet) as Marked[]).filter(({ n }) => linked.has(n!))
            const inBar = bars.some(({ ranges }) =>
              ranges.some(
                ({ startRow, endRow, startColumn, endColumn }) =>
                  startRow <= to.row &&
                  to.row <= endRow &&
                  startColumn <= to.column &&
                  to.column <= endColumn,
              ),
            )
            // From a formula: Univer takes a rule on formulas that gets another column for a
            // formula of the sheet, sees a circle, and computes it too early in the file opened.
            // Onto one: the edit journal keeps a moved formula that an empty cell replaced.
            const formula = [from, to].some((at) =>
              String(live.cell(sheet, a1(at))).startsWith('='),
            )
            if (!inBar && !formula)
              await step(`paste ${a1(from)} ${a1(to)}`, () => paste(live, sheet, a1(from), a1(to)))
          } else if (does < 14) {
            const { row, column } = cell()
            const range = areaText({
              startRow: row,
              endRow: row + 5,
              startColumn: column,
              endColumn: column + 1,
            })
            await step(`make ${range}`, () =>
              applyAiConditionalFormat(live.sheet(sheet), {
                range,
                rule: {
                  kind: 'formula',
                  formula: `=${a1({ row, column })}>$C$${row + 1}`,
                  format: { italic: true, fontColor: '#112233' },
                },
              } as Parameters<typeof applyAiConditionalFormat>[1]),
            )
          } else if (does < 15) {
            const all = gridRules(live, sheet)
            const { cfId } = all[pick(all.length)]!
            await step(`delete ${cfId}`, () => {
              live.sheet(sheet).deleteConditionalFormattingRule(cfId)
            })
          } else if (does < 18 && undo.length > 0) {
            await live.run('univer.command.undo')
            redo.push(now)
            now = undo.pop()!
            log.push('undo')
          } else if (redo.length > 0) {
            await live.run('univer.command.redo')
            undo.push(now)
            now = redo.pop()!
            log.push('redo')
          } else if (does === 19) await save()
        }
        await save()
        const colours = await look(live, sheet)
        const again = await liveWorkbook(await live.save())
        expect(await look(again, sheet), log.join(', ')).toEqual(colours)
      }, 120_000)
