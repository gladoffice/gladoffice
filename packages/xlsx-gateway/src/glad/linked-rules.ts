// SPDX-License-Identifier: Apache-2.0
/** Whether one of the new sections is the old rule on other cells: written new, it would lose its extension. */
export function onOtherCells(oldSection: string, newSections: readonly string[]): boolean {
  const rule = (section: string) =>
    section.replace(/<extLst\b[\s\S]*?<\/extLst>/, '').replace(/\s(?:sqref|priority)="[^"]*"/g, '')
  return newSections.some((section) => rule(section) === rule(oldSection))
}
