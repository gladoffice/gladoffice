// SPDX-License-Identifier: Apache-2.0
// Changed chart data at the save: written into the opened part, or, for a copy whose numbers
// differ from the original's, into parts of its own (docs-native-clipboard.md, Own copies).
import type JSZip from 'jszip'
import {
  parseChartPartXml,
  patchChartPartXml,
  patchChartWorkbookXlsxBase64,
  type ChartPatch,
} from '../chart'
import { CHART_COLOR_STYLE_CONTENT_TYPE, CHART_STYLE_CONTENT_TYPE } from '../chartex-build'
import { parseRels, resolveRelationshipTargetPath } from '../parse-package'
import { findChartWorkbookPath, type ParsedDocFull } from '../patch'
import { escapeXmlAttr } from '../xml-utils'
import { docxPartBase64 } from './read-part'

export type ChartEdit = { partPath: string; patch: ChartPatch }

/** The chart's part with its new numbers, and the workbook Word opens for Edit Data. */
export async function editedChart(parsed: ParsedDocFull, { partPath, patch }: ChartEdit) {
  const opened = parsed.extras.chartParts[partPath]
  if (!opened) return null
  const xml = patchChartPartXml(opened, patch)
  const { originalBytes } = parsed.internal
  const path = await findChartWorkbookPath(originalBytes, partPath)
  const held = path && (await docxPartBase64(originalBytes, path))
  if (!path || !held) return { xml }
  const shown = Object.keys(patch).length ? parseChartPartXml(xml, partPath) : null
  const series = shown?.series.map((s, i) => ({ ...s, name: s.name ?? `Series${i + 1}` }))
  const edited = series && (await patchChartWorkbookXlsxBase64(held, shown!.categories, series))
  return { xml, workbook: { path, base64: edited ?? held } }
}

/** the first number that leaves the names `named` gives free */
export function freeNumber(taken: (path: string) => boolean, named: (n: number) => string[]) {
  let n = 1
  while (named(n).some(taken)) n++
  return n
}

const relsOf = (part: string) => part.replace(/([^/]+)$/, '_rels/$1.rels')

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
  for (const [id, { type, target, targetMode }] of await parseRels(zip, relsOf(edit.partPath))) {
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
  const relsPath = relsOf(path)
  rels.set(relsPath, relsXml)
  const { workbook } = own
  if (workbook) workbooks.push({ xlsxPath: dir + xlsx, relsPath, relsXml, base64: workbook.base64 })
  const contentType = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'
  parts.push({ path, xml: own.xml, contentType })
  return path
}
