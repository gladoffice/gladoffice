// SPDX-License-Identifier: Apache-2.0
import { editedChart, type ParsedDocFull, type SaveOptions } from '@gladoffice/docx-engine'
import type { SavePlan } from './editor/convert/save-plan'

/** Update the chart caches and the workbook Word opens for Edit Data. */
export async function chartPartPatches(
  parsed: ParsedDocFull,
  patches: SavePlan['chartPatches'],
): Promise<Pick<SaveOptions, 'partXml' | 'partBinary'>> {
  const partXml: Record<string, string> = {}
  const partBinary: Record<string, string> = {}
  for (const edit of patches) {
    const edited = await editedChart(parsed, edit)
    if (!edited) continue
    partXml[edit.partPath] = edited.xml
    if (edited.workbook) partBinary[edited.workbook.path] = edited.workbook.base64
  }
  return {
    ...(Object.keys(partXml).length ? { partXml } : {}),
    ...(Object.keys(partBinary).length ? { partBinary } : {}),
  }
}
