// SPDX-License-Identifier: Apache-2.0
/**
 * How command search draws a Docs ribbon tab that is not shown (docs/spec/command-search.md):
 * each ribbon registers, under its root element, a function that draws a copy of itself on that
 * tab, with its live props, into a target and returns the function that removes it.
 */
export type RibbonDrawer = (tab: string, target: HTMLElement, lang?: string) => () => void

export const ribbonDrawers = new WeakMap<Element, RibbonDrawer>()
