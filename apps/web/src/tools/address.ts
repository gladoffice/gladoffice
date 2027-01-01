// SPDX-License-Identifier: Apache-2.0
// What a tool keeps in its address (`#/tools/units?from=km&to=mi`), so that a link opens it again.
import { ui } from '../lib/ui.svelte'

export const readQuery = (): URLSearchParams =>
  new URLSearchParams(location.hash.split('?')[1] ?? '')

/** replaces the query without a new entry in the history; an undefined value leaves the address */
export function writeQuery(values: Record<string, string | undefined>): void {
  const query = new URLSearchParams(
    Object.entries(values).filter((each): each is [string, string] => each[1] !== undefined),
  ).toString()
  const path = location.hash.split('?')[0]!
  history.replaceState(history.state, '', query ? `${path}?${query}` : path)
  ui.pageQuery = query
}
