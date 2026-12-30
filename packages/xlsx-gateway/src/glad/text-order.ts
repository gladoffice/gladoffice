// SPDX-License-Identifier: Apache-2.0
import { textOrder } from '@gladoffice/platform/text-order'

// The order Sort gives texts: the Region's language, as Excel takes the system's (docs/spec/
// editors/spreadsheet.md, Region formats). The app and the CLI name it; en until then.
let order = textOrder('en')

export function setSortLocale(locale: string): void {
  order = textOrder(locale)
}

export const compareText = (a: string, b: string): number => order(a, b)
