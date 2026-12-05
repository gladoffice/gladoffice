// SPDX-License-Identifier: Apache-2.0
// The structure fixture with its package parts reshaped: parts moved, renamed or rewritten
// to the spellings odd producers use (xlsx-package-parts.test.ts).
import JSZip from 'jszip'
import { buildStructureFixture } from '../fixture-builder'

export const RELS = 'xl/_rels/workbook.xml.rels'
export const TYPES = '[Content_Types].xml'

/** a fixture (buildStructureFixture by default) with `edit` applied to its parts (name → text) */
export async function reshaped(
  edit: (parts: Map<string, string>) => void,
  build: () => Promise<Buffer> = buildStructureFixture,
): Promise<Buffer> {
  const source = await JSZip.loadAsync(await build())
  const parts = new Map<string, string>()
  for (const name of Object.keys(source.files)) {
    if (!source.files[name]!.dir) parts.set(name, await source.file(name)!.async('text'))
  }
  edit(parts)
  const zip = new JSZip()
  for (const [name, text] of parts) zip.file(name, text)
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** `from` (which must be there) replaced by `to` in part `name` */
export function replaceIn(
  parts: Map<string, string>,
  name: string,
  from: string | RegExp,
  to: string,
): void {
  const before = parts.get(name)!
  if (typeof from === 'string' ? !before.includes(from) : !from.test(before))
    throw new Error(`${name} has no ${String(from)}`)
  parts.set(name, before.replace(from, to))
}

/** the workbook relationship with id `id`, as the fixture spells it */
export const relationship = (parts: Map<string, string>, id: string) =>
  new RegExp(`<Relationship Id="${id}"[^>]*/>`).exec(parts.get(RELS)!)![0]

/** the fixture without its calculation chain */
export function dropChain(parts: Map<string, string>): void {
  parts.delete('xl/calcChain.xml')
  replaceIn(parts, TYPES, /<Override PartName="\/xl\/calcChain.xml"[^>]*\/>/, '')
  replaceIn(parts, RELS, relationship(parts, 'rId4'), '')
}

/** moves sheet "Other" to `xl/<target>`, its A1 the formula Data!A10 */
export function moveOther(parts: Map<string, string>, target: string): void {
  parts.set(
    `xl/${target}`,
    parts.get('xl/worksheets/sheet2.xml')!.replace('<v>1</v>', '<f>Data!A10</f><v>10</v>'),
  )
  parts.delete('xl/worksheets/sheet2.xml')
  replaceIn(parts, TYPES, '/xl/worksheets/sheet2.xml', `/xl/${target}`)
  replaceIn(parts, RELS, 'Target="worksheets/sheet2.xml"', `Target="${target}"`)
}
