// SPDX-License-Identifier: Apache-2.0
import { applyTrackedChangesXml } from '../revision-xml'

const CHANGE = /<w:(?:tbl|tr|tc)PrChange\b/
/** Records the editor does not settle in a table: the old look leaves what they describe as it is. */
const OTHERS =
  /<w:([pr]PrChange|tblPrExChange|tblGridChange|numberingChange)\b(?:[^>]*\/>|[\s\S]*?<\/w:\1>)/g

/** A table's XML with the properties its tracked changes took away; null when it has no such change. */
export function tableBeforeXml(xml: string): string | null {
  if (!CHANGE.test(xml)) return null
  const { xml: before } = applyTrackedChangesXml(xml.replace(OTHERS, ''), 'reject', {
    type: 'formatting',
  })
  return CHANGE.test(before) ? null : before
}
