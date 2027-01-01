// SPDX-License-Identifier: Apache-2.0
// Reads a PivotTable of the opened file, when the editor first needs it.
import type { PivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { pageGrid } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import type { browserEntrySource as EntrySourceOf } from './archive-source'

export async function readPivot(
  client: Parameters<typeof EntrySourceOf>[0],
  bytes: Uint8Array,
  { path, cachePath }: { path: string; cachePath: string },
  date1904: boolean,
): Promise<PivotDefinition> {
  // the archive reader and its part parsers load with the first pivot read, out of
  // Sheets' first open (the save loads them in engine-tasks.ts)
  const [{ browserEntrySource }, { parsePivotDefinition }, ids] = await Promise.all([
    import('./archive-source'),
    import('@gladoffice/xlsx-gateway/gateway/xlsx-pivot'),
    import('@gladoffice/sheets-core/number-format-ids'),
  ])
  const source = await browserEntrySource(client, bytes)
  const parts = [await source.readText(path), await source.readText(cachePath)]
  const [pivotXml, cacheXml] = parts as [string, string]
  // the formats of data fields (sheets-agent.md, Pivot number format) and of members
  const styles =
    /\bnumFmtId="[1-9]/.test(parts.join('')) && (await source.has('xl/styles.xml'))
      ? ids.stylesNumberFormats(await source.readText('xl/styles.xml'))
      : new Map<number, string>()
  const format = (id: number) => styles.get(id) ?? ids.builtinNumberFormat(id)
  const timelines = (await source.paths()).some((part) => /timelineCache/i.test(part))
  return {
    ...parsePivotDefinition(pivotXml, cacheXml, format, date1904),
    pageGrid: pageGrid(pivotXml),
    timeline:
      timelines &&
      (await (
        await import('@gladoffice/xlsx-gateway/glad/pivot-remove')
      ).hasTimeline(source, path)),
  }
}
