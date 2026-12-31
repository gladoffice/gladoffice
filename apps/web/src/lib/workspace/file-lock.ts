// SPDX-License-Identifier: Apache-2.0
// Same file in several windows (docs/spec/shell.md): each tab that shows a file holds a Web
// Lock named after the file's browser-local id, the one its session entry and recovery copy
// use. A tab refused the lock is read-only; Edit here steals it, and the window that loses it
// becomes read-only. Loaded with the session's first file (state.svelte.ts), in the
// `file-lock` chunk with its strip (config/shared-helpers.ts): never in a first open.
import { platform } from '@gladoffice/platform'
import { savesFile } from '../../file-kind'
import { autosave, copiesOf, unsavedEdit } from './save'
import type { Tab } from './state.svelte'

/** a lock this window holds or asked for */
interface Claim {
  tab: Tab
  /** ends the held lock's callback, which releases the lock */
  release?: () => void
  /** counts the requests: the answer to an older one is ignored */
  asked: number
}

/** by file id */
const claims = new Map<string, Claim>()
const LOCK_PREFIX = 'gladoffice-file:'

/** The browser's Web Locks, where it has them (secure contexts only). */
function lockManager(): LockManager | undefined {
  // hoisted: save.ts, in a cycle with this module, can ask before the module has run (Vitest)
  return (globalThis.navigator as Partial<Navigator> | undefined)?.locks
}

/** `lost`: another window took editing over, rather than had it first */
function setElsewhere(tab: Tab, elsewhere: boolean, lost = false): void {
  if (tab.openElsewhere === elsewhere) return
  tab.openElsewhere = elsewhere
  if (tab.mounted) tab.send({ type: 'read-only', readOnly: elsewhere || tab.readOnly })
  // after the editor has committed its open drafts, which are edits too
  tab.lostRev = lost && unsavedEdit(tab) ? tab.editRev : undefined
  // the strip goes, and Edit here, which had the focus, with it
  if (!elsewhere) tab.send({ type: 'focus' })
  // unsaved work is in the recovery copy before the other window edits (shell.md, Data safety)
  if (tab.lostRev !== undefined) void autosave(tab)
}

function ask(locks: LockManager, id: string, claim: Claim, steal: boolean): void {
  const asked = ++claim.asked
  const current = () => claims.get(id) === claim && claim.asked === asked
  locks
    .request(`${LOCK_PREFIX}${id}`, steal ? { steal: true } : { ifAvailable: true }, (lock) => {
      // a stale answer gives a granted lock straight back
      if (!current()) return undefined
      setElsewhere(claim.tab, !lock)
      if (!lock) return undefined
      return new Promise<void>((resolve) => (claim.release = resolve))
    })
    .catch(() => {
      // another window's Edit here stole it (AbortError)
      if (!current()) return
      claim.release = undefined
      setElsewhere(claim.tab, true, true)
    })
}

/** the stored files a tab stands for: its document's, its own and the one it was made from */
export const idsOf = (tab: Tab): string[] =>
  [tab.docId, tab.file?.id, tab.seed?.id].filter((id) => id !== undefined)

/** the shared locks this window holds, by file id, each with its release */
const opened = new Map<string, () => void>()
const OPEN_PREFIX = 'gladoffice-open:'

/** Hold a shared lock for each file a tab shows, so that no window drops its stored copy. */
function syncOpen(locks: LockManager, ids: ReadonlySet<string>): void {
  for (const [id, release] of opened)
    if (!ids.has(id)) {
      opened.delete(id)
      release()
    }
  for (const id of ids)
    if (!opened.has(id)) {
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      opened.set(id, release)
      void locks.request(`${OPEN_PREFIX}${id}`, { mode: 'shared' }, () => held).catch(() => {})
    }
}

/**
 * The files open in any window, an older app's included, or only those one `edits`; undefined
 * without Web Locks.
 */
export async function openInAnyWindow(edits = false): Promise<string[] | undefined> {
  const snapshot = await lockManager()?.query()
  return snapshot?.held?.flatMap(({ name }) => {
    const prefixes = edits ? [LOCK_PREFIX] : [OPEN_PREFIX, LOCK_PREFIX]
    const prefix = prefixes.find((start) => name?.startsWith(start))
    return prefix ? [name!.slice(prefix.length)] : []
  })
}

/**
 * Hold the locks of the files these tabs show, and only those: a closed tab's goes, a tab
 * reopened in place on the same file keeps its window's lock (or its refusal).
 */
export function syncFileLocks(tabs: readonly Tab[]): void {
  const locks = lockManager()
  if (!locks) return
  syncOpen(locks, new Set(tabs.filter((tab) => !tab.closed).flatMap(idsOf)))
  const wanted = new Map<string, Tab>()
  for (const tab of tabs) {
    const id = tab.docId
    // a viewer never writes its file, but for the hex viewer (docs/spec/viewers.md)
    if (id && !tab.closed && savesFile(tab.kind) && !wanted.has(id)) wanted.set(id, tab)
  }
  for (const [id, claim] of claims) {
    const tab = wanted.get(id)
    if (!tab) {
      claims.delete(id)
      claim.release?.()
    } else if (tab !== claim.tab) {
      const elsewhere = claim.tab.openElsewhere
      claim.tab = tab
      setElsewhere(tab, elsewhere)
    }
  }
  for (const [id, tab] of wanted)
    if (!claims.has(id)) {
      const claim: Claim = { tab, asked: 0 }
      claims.set(id, claim)
      ask(locks, id, claim, false)
    }
}

/**
 * Whether the stored recovery copy is another window's, made after the last one of this tab: it
 * stays, and a tab that lost the right to edit does not ask again.
 */
export async function leavesCopy(tab: Tab, id: string): Promise<boolean> {
  const stored = await platform.autosave.get(id).catch(() => undefined)
  const own = copiesOf(tab).map(({ file }) => file.lastModified)
  const leaves = !!stored && stored.lastModified > Math.max(0, ...own)
  if (leaves) tab.lostRev = undefined
  return leaves
}

/**
 * Whether another window shows a document that has a recovery copy: Clear all data would
 * delete that window's unsaved work (shell.md, Install › Storage). A copy no window shows
 * (an orphan) does not count, nor does this window's own (its tabs are asked directly).
 */
export async function unsavedInOtherWindows(): Promise<boolean> {
  const ours = new Set([...claims].filter(([, claim]) => claim.release).map(([id]) => id))
  const [edited, copies] = await Promise.all([openInAnyWindow(true), platform.autosave.list()])
  return copies.some(({ id }) => edited?.includes(id) && !ours.has(id))
}

/** Edit here: take the file's lock from the window that holds it, without waiting. */
export function takeOver(tab: Tab): void {
  const locks = lockManager()
  const id = tab.docId
  const claim = id ? claims.get(id) : undefined
  if (locks && id && claim?.tab === tab) ask(locks, id, claim, true)
}
