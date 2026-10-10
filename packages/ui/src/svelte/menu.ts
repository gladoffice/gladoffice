// SPDX-License-Identifier: Apache-2.0
// Shared pieces of the Svelte menu controls (@gladoffice/ui/svelte/menu).

/** One entry of a MenuSelect list. */
export interface MenuOption {
  readonly value: string
  readonly label: string
  /** Static SVG markup shown before the label (border menu). */
  readonly icon?: string
}

/** One entry of an EditableMenuSelect list. */
export interface EditableMenuOption {
  readonly value: string
  readonly label: string
  /** draws a separator above the entry */
  readonly sep?: boolean
  /** group title shown above the entry (e.g. "System fonts") */
  readonly heading?: string
  /** CSS font-family the entry previews itself in (font name lists) */
  readonly font?: string
}

/** The menu caret (10 px chevron; apps size and colour `.chev` in their CSS). */
export const CARET_SVG =
  '<svg class="chev" width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5.5 9.25 12 15.75l6.5-6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg>'
