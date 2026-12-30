// SPDX-License-Identifier: Apache-2.0
// Saves of `fixtures/deleted-content.xlsx`, which has a `TK…KT` word in each thing a person can
// delete, in the shape Excel 365 writes.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect } from 'vitest'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
  type CellEdit,
  type EntrySource,
} from '../src/gateway/xlsx-gateway'

export const MARKED = readFileSync(join(__dirname, 'fixtures/deleted-content.xlsx'))
export const PIVOT = readFileSync(join(__dirname, '../../../fixtures/sheets/29-pivot-table.xlsx'))
export const DRAWING = 'xl/drawings/drawing1.xml'

type PlanArguments = Parameters<typeof planCellEditsToXlsx>
export interface Save {
  readonly edits?: CellEdit[]
  readonly ops?: PlanArguments[2]
  readonly charts?: PlanArguments[3]
  readonly sheets?: PlanArguments[4]
  readonly pages?: PlanArguments[12]
  readonly notes?: PlanArguments[13]
  readonly refreshed?: string[]
  readonly updates?: PlanArguments[17]
  readonly visuals?: PlanArguments[18]
  readonly pictures?: PlanArguments[27]
}

export const planOf = async (bytes: Buffer, save: Save, source?: EntrySource) =>
  planCellEditsToXlsx(
    source ?? (await createBufferEntrySource(bytes)),
    save.edits ?? [],
    save.ops,
    save.charts,
    save.sheets,
    ...([[], [], [], [], [], null, []] as const),
    save.pages,
    save.notes,
    [],
    [],
    save.refreshed,
    save.updates,
    save.visuals,
    ...([[], [], null, null, [], [], [], []] as const),
    save.pictures,
  )

export async function saved(bytes: Buffer, save: Save): Promise<Buffer> {
  return (await assembleWithJsZip(bytes, await planOf(bytes, save))).buffer
}

export const cell = (
  sheetName: string,
  row: number,
  column: number,
  value: string | number | null,
): CellEdit => ({
  sheetName,
  row,
  column,
  writeValue: true,
  cell: { value },
})
export const clear = (row: number, column = 0) => cell('Main', row, column, null)

export async function partsOf(bytes: Buffer): Promise<Map<string, string>> {
  const zip = await JSZip.loadAsync(bytes)
  const files = Object.values(zip.files).filter((file) => !file.dir)
  return new Map(
    await Promise.all(
      files.map(async (file) => [file.name, await file.async('binarystring')] as const),
    ),
  )
}

/** Every marked word of the package, printer settings (UTF-16) included. */
export async function words(bytes: Buffer): Promise<Set<string>> {
  const all = [...(await partsOf(bytes))].flat().join('\n').replaceAll('\0', '')
  return new Set(all.match(/TK[a-z]+KT/g))
}

export async function changed(bytes: Buffer, edit: (parts: Map<string, string>) => void) {
  const parts = await partsOf(bytes)
  edit(parts)
  const zip = new JSZip()
  for (const [name, text] of parts) zip.file(name, text, { binary: true })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

export async function withText(bytes: Buffer, part: string, from: string | RegExp, to: string) {
  return changed(bytes, (parts) => {
    const text = parts.get(part)!
    const next = text.replace(from, () => to)
    expect(next, `${part} has ${from}`).not.toBe(text)
    parts.set(part, next)
  })
}

/** A small generator with a seed (mulberry32), so that a failing order can be run again. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
