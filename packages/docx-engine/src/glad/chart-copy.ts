// SPDX-License-Identifier: Apache-2.0
// Changed chart data at the save: written into the opened part, or, for a copy whose numbers
// differ from the original's, into parts of its own (docs-native-clipboard.md, Own copies).
import { tagAttributes } from '@gladoffice/ooxml-repair/opc'
import { placeAt, rangeOf, relsPathFor, seriesXml, writeSheet } from '@gladoffice/pptx-engine'
import {
  materializeSharedFormulaGroups,
  type SharedFormulaCell,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type JSZip from 'jszip'
import { parseChartPartXml, patchChartPartXml, type ChartPatch } from '../chart'
import { CHART_COLOR_STYLE_CONTENT_TYPE, CHART_STYLE_CONTENT_TYPE } from '../chartex-build'
import { parseRels, resolveRelationshipTargetPath } from '../parse-package'
import { findChartWorkbookPath, type ParsedDocFull } from '../patch'
import { escapeXmlAttr } from '../xml-utils'
import { loadDocxZip } from '../zip-load'
import { dropOldNames, tableNames } from './chart-old-names'
import { docxPartBase64 } from './read-part'

export type ChartEdit = { partPath: string; patch: ChartPatch }

/** The chart's part with its new numbers, and the workbook Word opens for Edit Data. */
export async function editedChart(parsed: ParsedDocFull, edit: ChartEdit) {
  const { partPath, patch } = edit
  const opened = parsed.extras.chartParts[partPath]
  if (!opened) return null
  const xml = patchChartPartXml(opened, patch)
  const { originalBytes } = parsed.internal
  const path = await findChartWorkbookPath(originalBytes, partPath)
  const held = path && (await docxPartBase64(originalBytes, path))
  if (!path || !held) return { xml }
  // a workbook we cannot read stays as it is and never stops the save
  const base64 =
    patch.categories || patch.series
      ? await editWorkbook(held, opened, edit).catch(() => held)
      : held
  return { xml, workbook: { path, base64 } }
}

async function editWorkbook(held: string, xml: string, { partPath, patch }: ChartEdit) {
  const before = parseChartPartXml(xml, partPath)!
  const put = (ref: string | undefined, values: (string | number | null)[], old: unknown[]) => {
    const at = rangeOf(ref)
    if (!at) return []
    return values.flatMap((value, i) =>
      value === null || i >= at.n ? [] : [{ ...placeAt(at, i), value, old: String(old[i]) }],
    )
  }
  const writes = seriesXml(xml).flatMap(({ name, categories, values }, i) => {
    const change = patch.series?.[i]
    const was = before.series[i]!
    return [
      ...(patch.categories && i === 0 ? put(categories, patch.categories, before.categories) : []),
      ...(change?.name !== undefined ? put(name, [change.name], [was.name]) : []),
      ...(change?.values ? put(values[0], change.values, was.values) : []),
    ]
  })
  if (!writes.length) return held
  const zip = await loadDocxZip(Uint8Array.from(atob(held), (c) => c.charCodeAt(0)))
  const book = 'xl/workbook.xml'
  const rels = await parseRels(zip, relsPathFor(book))
  const workbook = await zip.file(book)!.async('string')
  const renames = []
  for (const [tag] of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const attrs = tagAttributes(tag)
    const cells = writes.filter((w) => w.sheet === attrs.get('name'))
    if (!cells.length) continue
    const path = resolveRelationshipTargetPath(book, rels.get(attrs.get('r:id')!)!.target)!
    renames.push(...(await tableNames(zip, path, cells)))
    const edited = ({ row, column }: SharedFormulaCell) =>
      cells.some(({ r, c }) => r === row + 1 && c === column + 1)
    const sheet = materializeSharedFormulaGroups(
      await zip.file(path)!.async('string'),
      ({ anchor, followers }) => edited(anchor) || followers.some(edited),
      () => false,
      'throw',
    )
    zip.file(path, writeSheet(sheet, cells, new Set()))
  }
  await dropOldNames(zip, renames)
  return zip.generateAsync({ type: 'base64', compression: 'DEFLATE' })
}

/** the first number that leaves the names `named` gives free */
function freeNumber(taken: (path: string) => boolean, named: (n: number) => string[]) {
  let n = 1
  while (named(n).some(taken)) n++
  return n
}

/** Puts the parts of a copy's own chart into the save's lists; the path of the chart part. */
export async function ownChart(
  { zip, parsed }: { zip: JSZip; parsed: ParsedDocFull },
  edit: ChartEdit,
  parts: { path: string; xml: string; contentType: string }[],
  workbooks: { xlsxPath: string; relsPath: string; relsXml: string; base64: string }[],
  rels: Map<string, string>,
): Promise<string | null> {
  const own = await editedChart(parsed, edit)
  if (!own) return null
  // beside the opened part, where its other relationships go on pointing right
  const dir = edit.partPath.slice(0, edit.partPath.lastIndexOf('/') + 1)
  const n = freeNumber(
    (path) => !!zip.file(path) || parts.some((part) => part.path === path),
    (i) => ['chart', 'style', 'colors'].map((name) => `${dir}${name}${i}.xml`),
  )
  const xlsx = `embeddings/workbook${n}.xlsx`
  let relsXml = ''
  for (const [id, rel] of await parseRels(zip, relsPathFor(edit.partPath))) {
    const { type, target, targetMode } = rel
    const outside = targetMode === 'External'
    const from = outside ? null : resolveRelationshipTargetPath(edit.partPath, target)
    let to = from && from === own.workbook?.path ? xlsx : target
    // Word keeps one style and one colours part for each chart
    const style = /\/chart(Color)?Style$/.exec(type)
    const xml = style && from && (await zip.file(from)?.async('string'))
    if (xml) {
      to = `${style[1] ? 'colors' : 'style'}${n}.xml`
      const contentType = style[1] ? CHART_COLOR_STYLE_CONTENT_TYPE : CHART_STYLE_CONTENT_TYPE
      parts.push({ path: dir + to, xml, contentType })
    }
    relsXml +=
      `<Relationship Id="${escapeXmlAttr(id)}" Type="${escapeXmlAttr(type)}" ` +
      `Target="${escapeXmlAttr(to)}"${outside ? ' TargetMode="External"' : ''}/>`
  }
  relsXml = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsXml}</Relationships>`
  const path = `${dir}chart${n}.xml`
  const relsPath = relsPathFor(path)
  rels.set(relsPath, relsXml)
  const { workbook } = own
  if (workbook) workbooks.push({ xlsxPath: dir + xlsx, relsPath, relsXml, base64: workbook.base64 })
  const contentType = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'
  parts.push({ path, xml: own.xml, contentType })
  return path
}
