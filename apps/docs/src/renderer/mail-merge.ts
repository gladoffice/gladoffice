// SPDX-License-Identifier: Apache-2.0
// File › Mail merge… (docs/spec/cli-merge.md, In Docs): its table, its preview and its files. The
// merge itself is docs-core's, as in the CLI.
import { unzipSync, zipSync } from 'fflate'
import { fieldOf, mergeDocument, type MergeRecord } from '@gladoffice/docs-core/mail-merge'
import { joinCopies, splitName } from '@gladoffice/docs-core/mail-merge-join'
import { MERGE_FIELD } from '@gladoffice/platform/text'
import { decodeText } from '@gladoffice/platform/text-legacy'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { rowsAsText } from '@gladoffice/platform/table-records'
import { docsMimeType } from '../web/docs-formats'
import type { ExportedFile } from '../web/host'

/** A chosen table as text: the first sheet of a workbook, or a CSV or TSV file. */
export async function tableText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!/\.xls[xm]$/i.test(file.name)) return decodeText(bytes)?.text ?? ''
  const [{ readSheetRows }, { partCaseFixed }] = await Promise.all([
    import('@gladoffice/xlsx-gateway/gateway/xlsx-gateway'),
    import('@gladoffice/xlsx-gateway/glad/part-case-check'),
  ])
  // it only hands the bytes to the zip reader, and finds the workbook's parts by exact name
  const respelled = await partCaseFixed(bytes, async (zip, names) => {
    const parts = unzipSync(zip, { filter: ({ name }) => names.includes(name) })
    return Object.entries(parts).map(([name, data]) => ({ name, bytes: data }))
  })
  const book = (respelled ?? bytes) as Parameters<typeof readSheetRows>[0]
  return rowsAsText(await readSheetRows(book))
}

interface MergeRequest {
  template: Uint8Array
  /** the document's name without its extension */
  stem: string
  records: MergeRecord[]
  labels: boolean
}

async function repaired(bytes: Uint8Array): Promise<Uint8Array> {
  const { repairPackage } = await import('@gladoffice/ooxml-repair')
  return repairPackage(bytes, 'docx')
}

const docx = (stem: string, bytes: Uint8Array): ExportedFile => ({
  name: `${stem}.docx`,
  bytes,
  mimeType: docsMimeType('docx'),
})

/** One document, each copy a section of its own. */
export async function mergedDocument(request: MergeRequest): Promise<ExportedFile> {
  const copies = mergeDocument(request.template, request.records, { labels: request.labels })
  return docx(
    `${request.stem}-merged`,
    await repaired(joinCopies(copies.map(({ parts }) => parts))),
  )
}

/** A ZIP of a document for each copy, named by its number and the first value of its record. */
export async function mergedFiles(request: MergeRequest): Promise<ExportedFile> {
  const { stem, records, template, labels } = request
  const files: Record<string, Uint8Array> = {}
  for (const [i, { parts, first }] of mergeDocument(template, records, { labels }).entries()) {
    const [value = ''] = records[first]!.values.values()
    const name = splitName(`{n}${value.trim() ? ' {{value}}' : ''}`, i + 1, () =>
      value.slice(0, 80),
    )
    files[`${stem} ${name}.docx`] = await repaired(zipSync(parts))
  }
  return { name: `${stem}-merged.zip`, bytes: zipSync(files), mimeType: 'application/zip' }
}

const BLOCKS = 'p,li,h1,h2,h3,h4,h5,h6,td,th,div,pre,blockquote,figcaption'

/** The fields of an element filled, also where one is in several formats. */
function fillElement(root: Element, record: MergeRecord, done: ReadonlySet<Element>): void {
  const lines = new Map<Element, Text[]>()
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const block = node.parentElement!.closest(BLOCKS) ?? root
    if ([...done].some((each) => each.contains(node))) continue
    lines.set(block, [...(lines.get(block) ?? []), node])
  }
  for (const nodes of lines.values()) {
    const line = nodes.map((node) => node.data).join('')
    for (const match of [...line.matchAll(MERGE_FIELD)].reverse()) {
      const { text, shown } = fieldOf(match[1]!, record)
      const value = text ?? shown
      if (value === undefined) continue
      const end = match.index + match[0].length
      let from = 0
      for (const node of nodes) {
        const to = from + node.data.length
        const [start, stop] = [Math.max(match.index, from), Math.min(end, to)]
        const put = match.index >= from && match.index < to ? value : ''
        from = to
        if (start < stop) node.replaceData(start - (to - node.data.length), stop - start, put)
      }
    }
  }
}

/**
 * The page's HTML with the fields of one record in it; with `labels`, of the sheet that begins
 * with it. The copy itself is made only once it is asked for.
 */
export function previewHtml(
  html: string,
  records: readonly MergeRecord[],
  at: number,
  labels: boolean,
): string {
  const page = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  const table = labels ? page.querySelector('table') : null
  const [first, ...rest] = [...(table?.querySelectorAll<HTMLElement>('td,th') ?? [])].filter(
    (cell) => cell.closest('table') === table,
  )
  // the page's widths differ by its lines: cells of one width in Word are pixels apart
  const widthOf = (cell: HTMLElement) => parseFloat(cell.style.width) || 0
  const sheet = first
    ? [first, ...rest.filter((cell) => Math.abs(widthOf(cell) - widthOf(first)) < 4)]
    : []
  const label = first?.cloneNode(true)
  sheet.forEach((cell, i) => {
    const record = records[at + i]
    cell.replaceChildren(...(record ? label!.cloneNode(true).childNodes : []))
    if (record) fillElement(cell, record, new Set())
  })
  fillElement(page.body, records[at]!, new Set(sheet))
  page.body.style.setProperty('zoom', '0.6')
  return `<!doctype html>${page.documentElement.outerHTML}`
}
