// SPDX-License-Identifier: Apache-2.0
// Each app's keyboard page (docs/spec/help-site.md, Guide pages): the apps with a Keyboard
// shortcuts list, and the two systems' lists joined into one table a row. Pure: the data step
// (scripts/help-data.ts) and the tests use it.

/** the apps with a Keyboard shortcuts list, in Home's order (editors.md, Keyboard shortcuts button) */
export const SHORTCUT_APPS = [
  'doc',
  'sheet',
  'slides',
  'pdf',
  'design',
  'site',
  'movie',
  'image',
  'svg',
  'text',
  'music',
  'audio',
  'subtitles',
] as const
export type ShortcutApp = (typeof SHORTCUT_APPS)[number]
/** their pages' ids: `shortcuts/doc` is `/help/shortcuts/doc` (lib/links.ts) */
export const SHORTCUT_PAGE_IDS: ReadonlySet<string> = new Set(
  SHORTCUT_APPS.map((app) => `shortcuts/${app}`),
)

/** the guides in the hub's order (Guide pages); a guide without a file is left out */
export const GUIDE_ORDER = [
  'getting-started',
  'ai',
  'privacy',
  'office-files',
  'publish-website',
  'website-content',
  'tools',
  'shortcuts',
  'troubleshooting',
  'desktop',
] as const

/** a list as one editor's `shortcutList` gives it on one system */
export interface ListGroup {
  title?: string
  rows: readonly { id?: string; label: string; keys: readonly string[]; ai?: boolean }[]
}

/** a row of a keyboard page: its name and its keys on each system */
export interface KeyRow {
  label: string
  /** Windows and Linux; empty where only a Mac has the row */
  win: string[]
  /** Mac; empty where only Windows and Linux have it */
  mac: string[]
  /** the desktop app's keys, where they differ from a browser tab's (Spreadsheet) */
  app?: string[]
  /** an AI command (the Document list): "needs AI set up" */
  ai?: true
}
export interface KeyGroup {
  title?: string
  rows: KeyRow[]
}

const rowKey = (row: ListGroup['rows'][number]) => row.id ?? row.label

/**
 * One table from the Windows and Linux list and the Mac list (and the desktop app's, on
 * Windows and Linux): rows matched by id, or by name where a list has no ids, in the Windows
 * and Linux order with a Mac-only row after the row before it.
 */
export function joinLists(
  win: readonly ListGroup[],
  mac: readonly ListGroup[],
  app?: readonly ListGroup[],
): KeyGroup[] {
  return win.map((group, g) => {
    const macRows = mac[g]?.rows ?? []
    const appRows = new Map((app?.[g]?.rows ?? []).map((r) => [rowKey(r), r]))
    const byKey = new Map(macRows.map((r) => [rowKey(r), r]))
    const rows: KeyRow[] = group.rows.map((row) => {
      const other = byKey.get(rowKey(row))
      const inApp = appRows.get(rowKey(row))
      const differs = inApp && inApp.keys.join('\n') !== row.keys.join('\n')
      return {
        label: row.label,
        win: [...row.keys],
        mac: other ? [...other.keys] : [],
        ...(differs ? { app: [...inApp.keys] } : {}),
        ...(row.ai ? { ai: true as const } : {}),
      }
    })
    const winKeys = new Set(group.rows.map(rowKey))
    macRows.forEach((row, i) => {
      if (winKeys.has(rowKey(row))) return
      const before = i ? rows.findIndex((r) => r.label === macRows[i - 1]!.label) : -1
      rows.splice(before + 1, 0, {
        label: row.label,
        win: [],
        mac: [...row.keys],
        ...(row.ai ? { ai: true as const } : {}),
      })
    })
    return { ...(group.title ? { title: group.title } : {}), rows }
  })
}
