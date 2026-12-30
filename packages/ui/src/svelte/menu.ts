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
  /** the label's language when it is not the page's (a language named in its own words) */
  readonly lang?: string
  /** what tells rows of one value apart (a Select's `number:1` and `string:1`); else the value */
  readonly key?: string
}

/** One entry of an EditableMenuSelect list. */
export interface EditableMenuOption {
  readonly value: string
  readonly label: string
  /** draws a separator above the entry */
  readonly sep?: boolean
}

/** The menu caret (`../caret.ts`, apart so a control that only draws it loads no menu code) */
export { CARET_SVG } from '../caret'

/**
 * A `.gladoffice-menu`'s keys (a WAI-ARIA menu): ↑, ↓, Home and End move the focus through its
 * enabled rows, round at the ends; Escape closes it with the focus back on its button and goes
 * no further, so a dialog around the menu stays open; Tab closes it and moves on. A menu drawn
 * by another library names its `rows`.
 */
export function menuRowsKey(
  event: KeyboardEvent,
  close: (refocus: boolean) => void,
  rows: HTMLElement[] = [
    ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>(
      ':scope > button:not(:disabled), :scope > [role="group"] > button:not(:disabled)',
    ),
  ],
): void {
  const at = rows.findIndex((row) => row.contains(document.activeElement))
  const index = {
    ArrowDown: at + 1,
    ArrowUp: at < 0 ? -1 : at - 1,
    Home: 0,
    End: -1,
  }[event.key]
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close(true)
  } else if (event.key === 'Tab') close(false)
  else if (index !== undefined && rows.length) {
    event.preventDefault()
    rows.at(index % rows.length)?.focus()
  }
}

/**
 * An opening menu inside `root` takes the keyboard on its first enabled row. Safari gives a
 * button pressed with the mouse no focus, so it takes this focus for the keyboard's and marks
 * the row; without a focused menu button before it, the focus is asked to stay unmarked.
 */
export function focusFirstRow(root: HTMLElement | null | undefined): void {
  const byButton = document.activeElement?.hasAttribute('aria-haspopup')
  root
    ?.querySelector<HTMLElement>('.gladoffice-menu > button:not(:disabled)')
    ?.focus(byButton ? undefined : { focusVisible: false })
}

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
