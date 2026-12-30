// SPDX-License-Identifier: Apache-2.0
import { applyPageNumType, applySectionSettings, applyTitlePg } from '@gladoffice/docx-engine'
import type { ResolvedPageSetup } from '../ai/page-setup'

/** Rewrite one sectPr XML slice with a resolved page setup (headless store and section-break paragraphs). */
export function applyResolvedPageSetup(sectPrXml: string, resolved: ResolvedPageSetup): string {
  let xml = applySectionSettings(sectPrXml, resolved.settings)
  if (resolved.titlePg !== undefined) xml = applyTitlePg(xml, resolved.titlePg)
  if (resolved.pgNum) xml = applyPageNumType(xml, resolved.pgNum.fmt, resolved.pgNum.start)
  return xml
}
