// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'

/**
 * Which editors this browser uses, for the installed app's metered prefetch
 * (docs/spec/shell.md, No editor before the first open). A count and a time per editor kind, kept in this
 * browser only: never sent anywhere, and no file names.
 */
const KEY = 'gladoffice-editor-use'

type EditorUse = Partial<Record<EditorKind, { n: number; at: number }>>

function read(): EditorUse {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return value && typeof value === 'object' ? (value as EditorUse) : {}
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

/** The editor used most, then the one used last when that is another: none on a first visit. */
export function usedEditors(): EditorKind[] {
  const entries = Object.entries(read()).filter(
    (entry): entry is [EditorKind, { n: number; at: number }] =>
      typeof entry[1]?.n === 'number' && typeof entry[1]?.at === 'number',
  )
  if (!entries.length) return []
  const most = entries.reduce((a, b) =>
    b[1].n > a[1].n || (b[1].n === a[1].n && b[1].at > a[1].at) ? b : a,
  )
  const last = entries.reduce((a, b) => (b[1].at > a[1].at ? b : a))
  return most[0] === last[0] ? [most[0]] : [most[0], last[0]]
}
