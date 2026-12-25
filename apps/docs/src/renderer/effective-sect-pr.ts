// SPDX-License-Identifier: Apache-2.0
import {
  applyPageNumType,
  applySectionSettings,
  applyTitlePg,
  defaultSectPrXml,
} from '@gladoffice/docx-engine'
import type { SectionInText } from '@gladoffice/docs-core/editor/sections-in-text'
import type { FileActionContext } from './file-actions'

/** a section's w:sectPr with what the stores hold for it */
export function effectiveSectPr(file: FileActionContext, { info }: SectionInText): string {
  if (info.pendingBreak) return info.sectPrXml
  const index = file.sections.findIndex((s) => s.lastBlockIndex === info.lastBlockIndex)
  const last = index === file.sections.length - 1
  let xml = info.sectPrXml || defaultSectPrXml(info.settings)
  if (last ? file.sectionDirty : file.sectionsDirty.includes(index)) {
    xml = applySectionSettings(xml, (last && file.section) || info.settings)
    xml = applyTitlePg(xml, last ? file.titlePg : info.titlePg)
  } else if (last && file.titlePgDirty) xml = applyTitlePg(xml, file.titlePg)
  if (last ? file.pgNumEdit !== null : file.pgNumDirtySections.includes(index)) {
    const pg = last ? file.pgNumEdit : { fmt: info.pageNumberFmt, start: info.pageNumberStart }
    xml = applyPageNumType(xml, pg?.fmt, pg?.start)
  }
  return xml
}
