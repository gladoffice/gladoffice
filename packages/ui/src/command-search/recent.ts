// SPDX-License-Identifier: Apache-2.0
// The recently used results per editor (docs/spec/command-search.md, Search quality): a
// convenience kept in this browser's storage where it is available, never needed.

const KEY = 'gladoffice.ui.commandSearchRecent'
const KEEP = 8

function read(): Record<string, string[]> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return value && typeof value === 'object' ? (value as Record<string, string[]>) : {}
  } catch {
    return {}
  }
}

/** The editor's recently used command ids, most recent first. */
export function recentFor(editor: string): string[] {
  const list = read()[editor]
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
}

/** Puts `id` first in the editor's recently used list. */
export function remember(editor: string, id: string): void {
  const all = read()
  all[editor] = [id, ...recentFor(editor).filter((other) => other !== id)].slice(0, KEEP)
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // storage blocked or full: the list is a convenience
  }
}
