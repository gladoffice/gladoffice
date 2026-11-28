// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import { currentKind } from './renamed-kinds'

/**
 * Which editors this browser uses, for the idle preload of a browser tab and the installed
 * app's metered prefetch (docs/spec/shell.md, No editor before the first open). A count and a time per editor kind, kept in this
 * browser only: never sent anywhere, and no file names.
 */
const KEY = 'gladoffice.shell.editorUse'

type EditorUse = Partial<Record<EditorKind, { n: number; at: number }>>

function read(): EditorUse {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!value || typeof value !== 'object') return {}
    // uses an older version counted under a renamed kind id count for the new one (shell.md,
    // Stored data from older versions): the counts add up, the later time wins
    const use: Record<string, { n: number; at: number }> = {}
    for (const [stored, entry] of Object.entries(value as EditorUse)) {
      if (typeof entry?.n !== 'number' || typeof entry?.at !== 'number') continue
      const kind = currentKind(stored)
      const before = use[kind]
      use[kind] = before ? { n: before.n + entry.n, at: Math.max(before.at, entry.at) } : entry
    }
    return use as EditorUse
  } catch {
    return {}
  }
}

/** Count one use of an editor; blocked storage records nothing. */
export function recordEditorUse(kind: EditorKind, now = Date.now()): void {
  try {
    const use = read()
    use[kind] = { n: (use[kind]?.n ?? 0) + 1, at: now }
    localStorage.setItem(KEY, JSON.stringify(use))
  } catch {
    /* no history without storage */
  }
}

function uses(): [EditorKind, { n: number; at: number }][] {
  return Object.entries(read()).filter(
    (entry): entry is [EditorKind, { n: number; at: number }] =>
      typeof entry[1]?.n === 'number' && typeof entry[1]?.at === 'number',
  )
}

/** Every editor this browser used before, last used first: none on a first visit. */
export function editorsUsedBefore(): EditorKind[] {
  return uses()
    .sort((a, b) => b[1].at - a[1].at)
    .map(([kind]) => kind)
}

/** The editor used most, then the one used last when that is another: none on a first visit. */
export function usedEditors(): EditorKind[] {
  const entries = uses()
  if (!entries.length) return []
  const most = entries.reduce((a, b) =>
    b[1].n > a[1].n || (b[1].n === a[1].n && b[1].at > a[1].at) ? b : a,
  )
  const last = entries.reduce((a, b) => (b[1].at > a[1].at ? b : a))
  return most[0] === last[0] ? [most[0]] : [most[0], last[0]]
}
