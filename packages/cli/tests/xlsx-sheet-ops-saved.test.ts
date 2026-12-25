// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { cells, part } from './xlsx-helpers'
import { blankWorkbook, cellEditsFromTable, writeWorkbook } from '../src/formats/xlsx-write'

const directories: string[] = []
afterEach(() =>
  directories.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })),
)
async function fixture(
  rows: (string | number)[][] = [
    ['Keep', 'Erase'],
    [7, '=A2*2'],
  ],
) {
  const dir = tempDir()
  directories.push(dir)
  const path = join(dir, 'book.xlsx')
  // Use the create command's workbook writer directly: importing create-run also
  // imports unrelated document fonts, whose hosted assets are absent in this worktree.
  await writeWorkbook(await blankWorkbook('table'), cellEditsFromTable('table', rows), path)
  const apply = async (operations: unknown[]) => {
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify(operations))
    const result = await run(['sheet', 'apply', path, '--ops', ops, '--json'])
    expect(result.code, result.stdout + result.stderr).toBe(0)
  }
  return { path, apply, ops: join(dir, 'ops.json') }
}

it('clearCell removes a saved value and formula while keeping neighboring cells', async () => {
  const { path, apply } = await fixture()
  expect((await cells(path, 'xl/worksheets/sheet1.xml')).get('B2')?.formula).toBe('A2*2')
  await apply([
    { op: 'clearCell', sheet: 'table', address: 'B1' },
    { op: 'clearCell', sheet: 'table', address: 'B2' },
  ])
  const saved = await cells(path, 'xl/worksheets/sheet1.xml')
  expect(saved.get('B1')?.value ?? null).toBeNull()
  expect(saved.get('B2')?.value ?? null).toBeNull()
  expect(saved.get('B2')?.formula).toBeUndefined()
  expect(saved.get('A1')).toEqual({ value: 'Keep' })
  expect(saved.get('A2')).toEqual({ value: 7 })
  expect(await part(path, 'xl/worksheets/sheet1.xml')).not.toContain('<f>A2*2</f>')
})

it('protectSheet refuses a password instead of dropping it', async () => {
  const { path, ops } = await fixture()
  const op = { op: 'protectSheet', sheet: 'table', protected: true, password: 'hunter2' }
  writeFileSync(ops, JSON.stringify([op]))
  const result = await run(['sheet', 'apply', path, '--ops', ops, '--json'])
  expect(result.code).toBe(1)
  expect(result.json().message).toContain('unknown field "password"')
  expect(result.stdout + result.stderr).not.toContain('hunter2')
  expect(await part(path, 'xl/worksheets/sheet1.xml')).not.toContain('<sheetProtection')
})

it('protectSheet writes what stays permitted, and a later op without allow keeps it', async () => {
  const { path, apply, ops } = await fixture()
  const protection = async () =>
    /<sheetProtection\b[^>]*>/.exec(await part(path, 'xl/worksheets/sheet1.xml'))?.[0]
  const protect = { op: 'protectSheet', sheet: 'table', protected: true }
  await apply([{ ...protect, allow: { sort: true, selectLockedCells: false } }, protect])
  const saved =
    '<sheetProtection sheet="1" objects="1" scenarios="1" selectLockedCells="1" sort="0"/>'
  expect(await protection()).toBe(saved)
  await apply([protect])
  expect(await protection()).toBe(saved)
  writeFileSync(ops, JSON.stringify([{ ...protect, protected: false, allow: { sort: true } }]))
  const refused = await run(['sheet', 'apply', path, '--ops', ops, '--json'])
  expect(refused.code).toBe(1)
  expect(refused.json().message).toContain('allow')
  expect(await protection()).toBe(saved)
})

it.each([
  ['a hash', '<sheetProtection hashValue="AA==" saltValue="AA==" spinCount="1" sheet="1"/>'],
  ['the old hash in single quotes', "<sheetProtection password='CBEB' sheet='1'/>"],
  ['names with a prefix', '<x:sheetProtection password="CBEB" sheet="1"/>'],
])('protectSheet leaves a sheet with a password as it is: %s', async (_, element) => {
  const { path, ops } = await fixture()
  const zip = await JSZip.loadAsync(readFileSync(path))
  const sheet = 'xl/worksheets/sheet1.xml'
  const plain = await zip.file(sheet)!.async('string')
  const xml = element.startsWith('<x:')
    ? plain.replace(/<(\/?)(\w+)(?=[\s/>])/g, '<$1x:$2').replace(' xmlns=', ' xmlns:x=')
    : plain
  zip.file(
    sheet,
    xml.replace(/<\/(?:x:)?sheetData>/, (end) => end + element),
  )
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  for (const op of [
    { op: 'protectSheet', protected: false },
    { op: 'protectSheet', protected: true, allow: { sort: true } },
    { op: 'formatRange', range: 'A1', format: { locked: false } },
  ]) {
    writeFileSync(ops, JSON.stringify([{ sheet: 'table', ...op }]))
    const result = await run(['sheet', 'apply', path, '--ops', ops, '--json'])
    expect(result.code, result.stdout).toBe(1)
    expect(result.json().message).toContain('protected with a password')
    expect(await part(path, sheet)).toContain(element)
  }
})

it('protectSheet changes only the named Archive sheet and false removes saved protection', async () => {
  // Keep the unrelated sheet formula-free so recalculation cannot rewrite its XML.
  const { path, apply } = await fixture([
    ['Keep', 'Erase'],
    [7, 14],
  ])
  await apply([{ op: 'addSheet', name: 'Archive' }])
  const workbook = await part(path, 'xl/workbook.xml')
  const relId = /<sheet\b[^>]*name="Archive"[^>]*r:id="([^"]+)"/.exec(workbook)?.[1]
  expect(relId).toBeDefined()
  const relationships = await part(path, 'xl/_rels/workbook.xml.rels')
  const rel = [...relationships.matchAll(/<Relationship\b[^>]*\/>/g)].find(([tag]) =>
    tag.includes(`Id="${relId}"`),
  )?.[0]
  const target = /\bTarget="([^"]+)"/.exec(rel ?? '')?.[1]
  expect(target).toBeDefined()
  const archivePart = target!.startsWith('/') ? target!.slice(1) : `xl/${target}`
  const untouched = await part(path, 'xl/worksheets/sheet1.xml')
  await apply([{ op: 'protectSheet', sheet: 'Archive', protected: true }])
  expect(await part(path, archivePart)).toMatch(/<sheetProtection\b[^>]*sheet="1"/)
  expect(await part(path, 'xl/worksheets/sheet1.xml')).toBe(untouched)
  await apply([{ op: 'protectSheet', sheet: 'Archive', protected: false }])
  expect(await part(path, archivePart)).not.toMatch(/<sheetProtection\b/)
  expect(await part(path, 'xl/worksheets/sheet1.xml')).toBe(untouched)
})

it('unmergeCells removes the selected saved merge and keeps another merge and its anchor values', async () => {
  const { path, apply } = await fixture()
  await apply([
    { op: 'mergeCells', sheet: 'table', range: 'A4:C4' },
    { op: 'mergeCells', sheet: 'table', range: 'A6:B6' },
    { op: 'setCell', sheet: 'table', address: 'A4', value: 'Unmerged title' },
    { op: 'setCell', sheet: 'table', address: 'A6', value: 'Merged title' },
  ])
  expect(await part(path, 'xl/worksheets/sheet1.xml')).toContain('<mergeCell ref="A4:C4"/>')
  await apply([{ op: 'unmergeCells', sheet: 'table', range: 'A4:C4' }])
  const xml = await part(path, 'xl/worksheets/sheet1.xml')
  expect(xml).not.toContain('<mergeCell ref="A4:C4"')
  expect(xml).toContain('<mergeCell ref="A6:B6"/>')
  const saved = await cells(path, 'xl/worksheets/sheet1.xml')
  expect(saved.get('A4')).toEqual({ value: 'Unmerged title' })
  expect(saved.get('A6')).toEqual({ value: 'Merged title' })
})
