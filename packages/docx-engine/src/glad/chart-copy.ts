// SPDX-License-Identifier: Apache-2.0
// Changed chart data at the save: written into the opened part, or, for a copy whose numbers
// differ from the original's, into parts of its own (docs-native-clipboard.md, Own copies).
import type JSZip from 'jszip'
import { patchChartPartXml, type ChartPatch } from '../chart'
import { CHART_COLOR_STYLE_CONTENT_TYPE, CHART_STYLE_CONTENT_TYPE } from '../chartex-build'
import { parseRels, resolveRelationshipTargetPath } from '../parse-package'
import { findChartWorkbookPath, type ParsedDocFull } from '../patch'
import { relationshipPartPath } from '../resource-cleanup'
import { escapeXmlAttr } from '../xml-utils'
import { docxPartBase64 } from './read-part'

export type ChartEdit = { partPath: string; patch: ChartPatch }

/** The chart's part with its new numbers, and the workbook Word opens for Edit Data. */
export async function editedChart(parsed: ParsedDocFull, edit: ChartEdit) {
  const { partPath, patch } = edit
  let opened = parsed.extras.chartParts[partPath]
  if (!opened) return null
  if (patch.title !== undefined && opened.includes('<c:plotArea')) {
    // The first title inside the plot area belongs to an axis.
    const at = opened.indexOf('<c:plotArea')
    const head = opened
      .slice(0, at)
      .replace(/<c:autoTitleDeleted(?:\s+val="(?:1|true)")?\s*\/>/, '')
      .replace(/<c:title\s*\/>/, '<c:title></c:title>')
    opened =
      (/<c:title[ >]/.test(head)
        ? head
        : head.replace(/<c:chart\b[^>]*>/, '$&<c:title></c:title>')) + opened.slice(at)
  }
  const { originalBytes } = parsed.internal
  const path = await findChartWorkbookPath(originalBytes, partPath)
  const held = path && (await docxPartBase64(originalBytes, path))
  // a workbook we cannot read stays as it is and never stops the save
  // The PowerPoint and Excel engines it needs would be half of what Docs loads to open.
  const data =
    held && (patch.categories || patch.series)
      ? await (await import('./chart-workbook')).editWorkbook(held, opened, edit).catch(() => null)
      : null
  const xml = patchChartPartXml(opened, data?.patch ?? patch)
  return path && held ? { xml, workbook: { path, base64: data?.base64 ?? held } } : { xml }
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
  books: { xlsxPath: string; relsPath: string; relsXml: string; base64: string }[],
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
  for (const [id, rel] of await parseRels(zip, relationshipPartPath(edit.partPath))) {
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
  const relsPath = relationshipPartPath(path)
  rels.set(relsPath, relsXml)
  const { workbook } = own
  if (workbook) books.push({ xlsxPath: dir + xlsx, relsPath, relsXml, base64: workbook.base64 })
  const contentType = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'
  parts.push({ path, xml: own.xml, contentType })
  return path
}
