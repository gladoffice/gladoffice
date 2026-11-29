// SPDX-License-Identifier: Apache-2.0
import {
  findChartWorkbookPath,
  parseChartPartXml,
  patchChartPartXml,
  patchChartWorkbookXlsxBase64,
  readDocxPartBase64,
  type ParsedDocFull,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import type { SavePlan } from './editor/convert/save-plan'

/** Update the chart caches and the workbook Word opens for Edit Data. */
export async function chartPartPatches(
  parsed: ParsedDocFull,
  patches: SavePlan['chartPatches'],
): Promise<Pick<SaveOptions, 'partXml' | 'partBinary'>> {
  const partXml: Record<string, string> = {}
  const partBinary: Record<string, string> = {}
  const original = parsed.internal.originalBytes
  for (const { partPath, patch } of patches) {
    const part = parsed.extras.chartParts[partPath]
    if (!part) continue
    const patched = patchChartPartXml(part, patch)
    partXml[partPath] = patched
    const wbPath = await findChartWorkbookPath(original, partPath)
    const wb = wbPath ? await readDocxPartBase64(original, wbPath) : null
    const display = wb ? parseChartPartXml(patched, partPath) : null
    if (wbPath && wb && display) {
      const updated = await patchChartWorkbookXlsxBase64(
        wb,
        display.categories,
        display.series.map((s, i) => ({
          name: s.name ?? `Series${i + 1}`,
          values: s.values,
        })),
      )
      if (updated) partBinary[wbPath] = updated
    }
  }
  return {
    ...(Object.keys(partXml).length ? { partXml } : {}),
    ...(Object.keys(partBinary).length ? { partBinary } : {}),
  }
}
