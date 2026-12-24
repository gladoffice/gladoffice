// SPDX-License-Identifier: Apache-2.0
// The pictures no cell shows any more (docs/spec/editors/spreadsheet.md, Copies of cells). Excel's
// lists are read by place, so every entry stays: its picture becomes a blank one, its text goes.
import { spliceSpans } from '@gladoffice/ooxml-repair/opc'
import {
  allocatePartPath,
  registerContentTypeDefault,
  relativeTarget,
  relsPathFor,
  type MutablePackage,
} from '../gateway/xlsx-drawing-add'
import type { SavePackage } from './save-parts'

/** What a cell names its picture by: the number of its record (`vm="1`), or the name WPS gave it. */
export const CELL_PICTURE = /<(?:\w+:)?c\b[^>]*?\s(vm="\d+)|DISPIMG\((?:"|&quot;|&#34;)([^"&]+)/g
/** One transparent pixel. */
const BLANK =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='

/** An entry of a list: `text` without its picture's own text, `ids` its pictures' relationships. */
type Entry = { start: number; end: number; text: string; gone: boolean; ids: string[] }

const itemsOf = (xml: string, tag: string) =>
  Array.from(
    xml.matchAll(new RegExp(`<((?:\\w+:)?)${tag}\\b[^>]*?(?:/>|>[\\s\\S]*?</\\1${tag}>)`, 'g')),
    ({ 0: text, index: start }) => ({ text, start, end: start + text.length }),
  )
const textsOf = (xml = '', tag: string) => itemsOf(xml, tag).map(({ text }) => text)
const attribute = (xml: string | undefined, name: string) =>
  new RegExp(`\\s(?:\\w+:)?${name}="([^"]*)"`).exec(xml ?? '')?.[1] ?? ''

/** Blanks the pictures `free` names, as no cell does any more; `parts`: a part by its kind. */
export async function blankCellPictures(
  pkg: SavePackage & MutablePackage,
  parts: ReadonlyMap<string, string>,
  free: ReadonlySet<string>,
  touched: Set<string>,
): Promise<void> {
  const read = async (kind: string) => (parts.has(kind) ? pkg.readText(parts.get(kind)!) : '')
  /** Entries of a part with the relationships of their pictures, which `list` holds. */
  const blank = async (kind: string, entries: readonly Entry[], list = kind) => {
    const gone = entries.filter((entry) => entry.gone)
    if (gone.length === 0) return
    const shown = new Set(entries.flatMap((entry) => (entry.gone ? [] : entry.ids)))
    const ids = new Set(gone.flatMap((entry) => entry.ids).filter((id) => !shown.has(id)))
    const relsPath = relsPathFor(parts.get(list)!)
    pkg.write(parts.get(kind)!, spliceSpans(await read(kind), gone))
    touched.add(parts.get(kind)!)
    if (ids.size === 0) return
    const path = await allocatePartPath(pkg, 'xl/media/image', '.png')
    const target = ` Target="${relativeTarget(parts.get(list)!, path)}"`
    const rels = (await pkg.readText(relsPath)).replace(/<(?:\w+:)?Relationship\s[^>]*>/g, (rel) =>
      ids.has(attribute(rel, 'Id')) ? rel.replace(/\sTarget="[^"]*"/, () => target) : rel,
    )
    pkg.addBinary(
      path,
      Uint8Array.from(atob(BLANK), (char) => char.charCodeAt(0)),
    )
    pkg.write(relsPath, rels)
    touched.add(path).add(relsPath)
    await registerContentTypeDefault(pkg, 'png', 'image/png', touched)
  }

  const wps = itemsOf(await read('cellImage'), 'cellImage').map(({ text, ...span }) => ({
    ...span,
    text: text.replace(/\sdescr="[^"]*"/, ''),
    gone: free.has(attribute(text, 'name')),
    ids: Array.from(text.matchAll(/\sr:embed="([^"]*)"/g), ([, id]) => id!),
  }))
  await blank('cellImage', wps)

  const kinds = textsOf(await read('rdRichValueStructure'), 's').map((kind) => textsOf(kind, 'k'))
  // values that name each other (linked data types) are not followed
  if (kinds.flat().some((key) => / t="[ar]"/.test(key))) return
  // a cell's vm → its record → the rich value → its place in the list of pictures
  const metadata = await read('sheetMetadata')
  const future = textsOf(metadata, 'futureMetadata').find((text) => text.includes('"XLRICHVALUE"'))
  const records = textsOf(future, 'bk').map((record) => attribute(record, 'i'))
  const cells = textsOf(textsOf(metadata, 'valueMetadata')[0], 'bk').map(
    (cell) => records[Number(attribute(cell, 'v'))],
  )
  const shown = new Set(cells.filter((_value, at) => !free.has(`vm="${at + 1}`)))
  const ids = textsOf(await read('richValueRel'), 'rel').map((rel) => attribute(rel, 'id'))
  const values = itemsOf(await read('rdRichValue'), 'rv').flatMap(({ text, ...span }, at) => {
    const keys = kinds[Number(attribute(text, 's'))] ?? []
    // the first piece is the tag before the fields
    const fields = text.split('<v>')
    const place = keys.findIndex((key) => key.includes('_rvRel:LocalImageIdentifier'))
    const id = place < 0 ? undefined : ids[Number.parseInt(fields[place + 1] ?? '')]
    if (id === undefined) return []
    const said = fields.map((field, n) =>
      / t="s"/.test(keys[n - 1] ?? '') ? field.replace(/^[^<]*/, '') : field,
    )
    const gone = cells.includes(String(at)) && !shown.has(String(at))
    return [{ ...span, text: said.join('<v>'), gone, ids: [id] }]
  })
  await blank('rdRichValue', values, 'richValueRel')
}
