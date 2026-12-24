// SPDX-License-Identifier: Apache-2.0
// The order Sort gives texts: the Region's language, as Excel takes the system's (docs/spec/
// editors/spreadsheet.md, Region formats). The app and the CLI name it; en until then.
let collator: Intl.Collator

export function setSortLocale(locale: string): void {
  collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
}
setSortLocale('en')

export const compareText = (a: string, b: string): number => collator.compare(a, b)
