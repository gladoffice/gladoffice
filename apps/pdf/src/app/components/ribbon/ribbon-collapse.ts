// SPDX-License-Identifier: Apache-2.0
/**
 * What the ribbon tells its groups (which ones show as a single menu button), and what its
 * menu buttons tell the command search (their rows, which exist only while a menu is open;
 * docs/spec/command-search.md).
 */
import { getContext, setContext } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';

const KEY = Symbol('pdf-ribbon-collapse');

export function provideCollapsedGroups(): SvelteSet<string> {
  return setContext(KEY, new SvelteSet<string>());
}

export function collapsedGroups(): SvelteSet<string> | undefined {
  return getContext<SvelteSet<string> | undefined>(KEY);
}

/** A ribbon menu button's rows by its command id, read by the command search. */
export type RibbonMenuRows = Map<string, () => readonly ActionMenuEntry[]>;
/** The context key of `RibbonMenuRows`, given only where the search draws a tab to read it. */
export const RIBBON_MENU_ROWS = Symbol('pdf-ribbon-menu-rows');

export function ribbonMenuRows(): RibbonMenuRows | undefined {
  return getContext<RibbonMenuRows | undefined>(RIBBON_MENU_ROWS);
}
