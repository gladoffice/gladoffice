// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Shared pieces of the menu controls (@gladoffice/ui/svelte/menu); the
// option index helpers moved here from dropdown.tsx so the Svelte controls share them.

/** One entry of a MenuSelect list. */
export interface MenuOption {
  readonly value: string
  readonly label: string
  /** Static SVG markup shown before the label (border menu). */
  readonly icon?: string
  /** shown, but cannot be picked */
  readonly disabled?: boolean
  /** the name of the group the row belongs to (rows of one group stay together) */
  readonly group?: string
}

/** One entry of an EditableMenuSelect list. */
export interface EditableMenuOption {
  readonly value: string
  readonly label: string
  /** draws a separator above the entry */
  readonly sep?: boolean
}

/** The menu caret (10 px chevron; apps size and colour `.chev` in their CSS). */
export const CARET_SVG =
  '<svg class="chev" width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5.5 9.25 12 15.75l6.5-6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg>'

/** The first enabled option from `start` in direction `step`; -1 if none. */
export function nextEnabledIndex(
  options: ReadonlyArray<{ readonly value?: string; readonly disabled?: boolean }>,
  start: number,
  step: 1 | -1,
): number {
  for (let i = start; i >= 0 && i < options.length; i += step) {
    if (!options[i]!.disabled) return i
  }
  return -1
}

export function reconcileActiveIndex(
  options: ReadonlyArray<{ readonly value?: string; readonly disabled?: boolean }>,
  active: number,
  value?: string,
): number {
  if (active >= 0 && active < options.length && !options[active]!.disabled) return active
  if (value !== undefined) {
    const selected = options.findIndex((option) => option.value === value)
    if (selected >= 0 && !options[selected]!.disabled) return selected
  }
  const start = active >= 0 && active < options.length ? active : 0
  const forward = nextEnabledIndex(options, start, 1)
  return forward >= 0 ? forward : nextEnabledIndex(options, Math.min(start, options.length - 1), -1)
}
