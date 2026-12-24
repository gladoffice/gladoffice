// SPDX-License-Identifier: Apache-2.0
// The writer knows extended validation rules, our reader (apps/sheets/native/xlsx-engine) does not
// show them yet. What the person never saw must not be lost by a save.
// This file goes when the reader shows them.
import { DvEditError, type DvApplyOptions } from '../gateway/xlsx-dv'

/** The options of a rules save; refuses a full list where the sheet has rules the reader did not show. */
export function unreadRules(worksheetXml: string, options: DvApplyOptions): DvApplyOptions {
  if (!options.append && /<x14:dataValidation\b/.test(worksheetXml)) {
    throw new DvEditError(
      'This sheet has extended (x14) data validation — editing its rules is not supported yet.',
    )
  }
  return { ...options, plainForm: true }
}

/** Whether one of the new sections is the old rule on other cells: written new, it would lose its extension. */
export function onOtherCells(oldSection: string, newSections: readonly string[]): boolean {
  const rule = (section: string) =>
    section.replace(/<extLst\b[\s\S]*?<\/extLst>/, '').replace(/\s(?:sqref|priority)="[^"]*"/g, '')
  return newSections.some((section) => rule(section) === rule(oldSection))
}
