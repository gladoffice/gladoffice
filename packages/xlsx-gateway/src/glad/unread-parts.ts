// SPDX-License-Identifier: Apache-2.0
// The writer knows two things our reader (apps/sheets/native/xlsx-engine) does not show yet:
// extended validation rules and threads. What the person never saw must not be lost by a save.
// This file goes when the reader shows both.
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

/** Whether a note's text is the text that stands for a thread in older apps, edited or not: Excel starts it with a notice. */
export function handsMirrorBack(
  text: string,
  mirror: { readonly author: string; readonly text: string } | undefined,
): boolean {
  const notice = mirror?.text.split('\n', 1)[0]
  return !!notice && mirror!.author.startsWith('tc=') && text.split('\n', 1)[0] === notice
}
