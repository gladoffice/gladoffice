// SPDX-License-Identifier: Apache-2.0
// The names a chart had before leave its workbook (docs/spec/docs-source-roundtrip.md, What was
// deleted is gone): `sheet1.xml` holds the new ones as inline strings already.
import { emptyStrings, STRING_CELL } from '@gladoffice/ooxml-repair/shared-strings'
import type JSZip from 'jszip'
import { escapeXmlAttr } from '../xml-utils'

export async function dropOldNames(zip: JSZip, series: { name: string }[]): Promise<void> {
  // the columns of the table Word lays over the data repeat the first row, each name once
  const rels = await zip.file('xl/worksheets/_rels/sheet1.xml.rels')?.async('string')
  const names = series.map(({ name }) => name.toLowerCase())
  for (const [, path] of rels?.matchAll(/\/(tables\/[^/"']+\.xml)["']/g) ?? []) {
    const table = (await zip.file(`xl/${path}`)?.async('string')) ?? ''
    if (!/<table\b[^>]*\sref="A1:/.test(table)) continue
    let i = -2
    const next = table.replace(/(<tableColumn\b[^>]*?\sname=")[^"]*/g, (all, head: string) => {
      if (++i < 0) return all
      const first = names[i] && names.indexOf(names[i]!) === i
      return head + (first ? escapeXmlAttr(series[i]!.name) : `Column${i + 2}`)
    })
    zip.file(`xl/${path}`, next)
  }

  const strings = zip.file(/^xl\/sharedStrings\.xml$/i)[0]
  const sheets = await Promise.all(zip.file(/^xl\/\w*sheets\/[^/]+$/).map((f) => f.async('string')))
  // a comment or CDATA between a cell's tags hides what it names
  if (!strings || sheets.some((xml) => xml.includes('<!'))) return
  const cells = sheets.flatMap((xml) => Array.from(xml.matchAll(STRING_CELL), ([, i]) => i))
  const used = new Set(cells)
  const kept = emptyStrings(await strings.async('string'), (i) => !used.has(i))
  const count = /(<(?:\w+:)?sst\b[^>]*?\scount=")\d+/
  zip.file(
    strings.name,
    kept.replace(count, (_all, head: string) => `${head}${cells.length}`),
  )
}
