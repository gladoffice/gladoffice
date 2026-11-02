// SPDX-License-Identifier: Apache-2.0
/** The ribbon panel tells its groups which ones show as a single menu button. */
import { getContext, setContext } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

const KEY = Symbol('pdf-ribbon-collapse');

export function provideCollapsedGroups(): SvelteSet<string> {
  return setContext(KEY, new SvelteSet<string>());
}

export function collapsedGroups(): SvelteSet<string> | undefined {
  return getContext<SvelteSet<string> | undefined>(KEY);
}
