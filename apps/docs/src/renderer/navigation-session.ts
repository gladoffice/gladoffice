// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract framework-free navigation session preferences.
import type { Editor } from '@tiptap/core'
import { MAX_HEADING_LEVEL } from '@gladoffice/docs-core/editor/nav-outline'
export type NavTab = 'headings' | 'pages' | 'results'

/** per-document-session pane state (Word keeps collapse state until the document closes) */
interface NavSession {
  tab: NavTab
  collapsed: Set<string>
  maxLevel: number
  query: string
}

/** mirror the document-scoped half that outlives the document (see NavPrefs) */
export const persistSession = (s: NavSession): void =>
  writePrefs({ tab: s.tab, maxLevel: s.maxLevel })

const sessions = new WeakMap<Editor, NavSession>()
export const sessionOf = (editor: Editor): NavSession => {
  let s = sessions.get(editor)
  if (!s) {
    const prefs = readPrefs()
    s = { tab: prefs.tab, collapsed: new Set(), maxLevel: prefs.maxLevel, query: '' }
    sessions.set(editor, s)
  }
  return s
}

export const WIDTH_KEY = 'aidocs.navWidth'
export const MIN_WIDTH = 180
export const MAX_WIDTH = 560
const DEFAULT_WIDTH = 232

export const readWidth = (): number => {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY))
    return n >= MIN_WIDTH && n <= MAX_WIDTH ? n : DEFAULT_WIDTH
  } catch {
    return DEFAULT_WIDTH
  }
}

/**
 * Pane preferences that outlive the document: which sub-view was last used and
 * how deep the outline was opened. These seed a NEW editor's session, so
 * reopening the app lands where you left off instead of resetting to a blank
 * outline.
 *
 * The search query is deliberately NOT here. It would seed every new session, so
 * opening any other document would land on the Results tab already running the
 * previous document's search — Word never carries a search string into another
 * document. For the same reason a stored 'results' reads back as 'headings': a
 * tab with no query is an empty view.
 *
 * The collapsed set is deliberately not here either — it is keyed by heading
 * text, so another document's folds mean nothing in this one. It stays in the
 * per-editor session, which already survives closing and reopening the pane.
 */
const PREFS_KEY = 'aidocs.navPrefs'
/** a stored Results tab is meaningless without its query, so it reads back as Headings */
const PERSISTED_TABS: readonly NavTab[] = ['headings', 'pages']

interface NavPrefs {
  tab: NavTab
  maxLevel: number
}

const readPrefs = (): NavPrefs => {
  const fallback: NavPrefs = { tab: 'headings', maxLevel: MAX_HEADING_LEVEL }
  // one guard for both failure modes: storage unavailable (private mode) and a
  // value that is missing, hand-edited or truncated — none of which may break
  // the pane
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<NavPrefs>
    const level = Number(parsed.maxLevel)
    return {
      tab: PERSISTED_TABS.includes(parsed.tab as NavTab) ? (parsed.tab as NavTab) : fallback.tab,
      maxLevel:
        Number.isInteger(level) && level >= 1 && level <= MAX_HEADING_LEVEL
          ? level
          : fallback.maxLevel,
    }
  } catch {
    return fallback
  }
}

/** exported for tests: the parsing/validation is the part that must not throw */
export const readNavPrefs = readPrefs

const writePrefs = (prefs: NavPrefs): void => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // quota or storage disabled: the pane still works, it just will not remember
  }
}
