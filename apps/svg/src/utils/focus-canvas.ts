// SPDX-License-Identifier: Apache-2.0

/** Gives the focus to the canvas of the editor `inside` is in, so the editor hears the keys. */
export function focusCanvas(inside: Element | undefined): void {
  inside
    ?.closest('.gladoffice-svg')
    ?.querySelector<HTMLElement>('.canvas-viewport')
    ?.focus({ preventScroll: true })
}
