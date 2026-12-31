// SPDX-License-Identifier: Apache-2.0
// Git folders in the shell (docs/spec/git-folder.md): the desktop app's only. Loaded when
// `platform.gitFolder` exists, by a save, a mount, an AI session or Version history. Nothing
// here writes, moves or removes the user's files but to-folder.ts, after a save: history is
// read, and each save adds to it.
import { type GitVersion, type OfficeFile, platform } from '@gladoffice/platform'
import { packPackage, packageMimetype } from '@gladoffice/platform/package-folder'
import { referencedMedia } from '@gladoffice/platform/audio-package'
import { GLADAUDIO_MIMETYPE } from '@gladoffice/platform/zip-head'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import { htmlLang } from '@gladoffice/i18n'
import { currentLang, t } from '../i18n/runtime.svelte'
import '../i18n/en-late'
import { formatBytes } from '../file-kind'
import { messageForError } from '../lib/error-message'
import { notify } from '../lib/notices.svelte'
import { askConfirm, askText } from '../lib/dialogs.svelte'
import type { Tab } from '../lib/workspace/state.svelte'
import { reopenUnsaved } from '../lib/workspace/tabs'
import { holdLocalVersions, keepVersion } from '../lib/workspace/keep-version'
import { MAX_TOTAL_BYTES } from '../versions/store'
import { type GitSave, commitSaved, gitSavePlan } from './commit'
import {
  aiMessage,
  commitSummary,
  outsideAiMessage,
  restoreMessage,
  saveMessage,
  summaryEntries,
} from './messages'
import { outsideEdits, watchAiEdits } from './ai-commits'
import { keepAsFolder } from './to-folder'
import { pageBridge } from '../lib/page-bridge.svelte'

export { askNoteOnSave } from './prefs'

const host = () => platform.gitFolder
/**
 * The tab's file on disk: its handle's path, else the path an outside agent saved it to. A
 * file opened again (Recent files, a restored session) has its stored handle recalled first.
 */
async function pathOf(tab: Tab): Promise<string | undefined> {
  if (tab.file) await platform.files.recall?.(tab.file.id).catch(() => undefined)
  return (tab.file ? platform.files.path?.(tab.file.id) : undefined) ?? tab.outside?.path
}

/** The tab is in a git folder, or no longer: its File menu offers Save with note… then. */
function mark(tab: Tab, inside: boolean): void {
  // state: the shell's File menu effect (App.svelte) sends the new offer to every editor
  tab.inGitFolder = inside
}

/**
 * Each document's versions are made one after another (docs/spec/git-folder.md, Saving): a
 * version's changes are counted against the one before it.
 */
const queues = new Map<string, Promise<unknown>>()
function queued<T>(path: string, run: () => Promise<T>): Promise<T> {
  const next = (queues.get(path) ?? Promise.resolve()).catch(() => undefined).then(run)
  const settled = next.catch(() => undefined)
  queues.set(path, settled)
  void settled.then(() => {
    if (queues.get(path) === settled) queues.delete(path)
  })
  return next
}

/**
 * The versions under way, made: what closing the window waits for, since a save's tab is
 * clean before its version is committed (docs/spec/git-folder.md, Saving).
 */
export async function versionsSettled(): Promise<void> {
  while (queues.size || saves.size) await Promise.all([...queues.values(), ...saves])
}

/**
 * Saves under way, from their write until their version is queued: the tab is clean and
 * Saved shows before the destination's folder is looked up.
 */
const saves = new Set<Promise<void>>()
export function holdVersions(): () => void {
  let release = () => {}
  const save = new Promise<void>((resolve) => (release = resolve))
  saves.add(save)
  return () => {
    saves.delete(save)
    release()
  }
}

/** Where the tab's next save goes in a git folder, if it is in one (and its mark). */
export async function planGitSave(tab: Tab): Promise<GitSave | undefined> {
  const git = host()
  if (!git || !tab.file) return undefined
  const plan = await gitSavePlan(git, await pathOf(tab)).catch(() => undefined)
  mark(tab, !!plan)
  return plan
}

/** Save with note…, or every save with Settings › Ask for a note: the note, or undefined. */
export const askSaveNote = (value = ''): Promise<string | undefined> =>
  askText({ title: t('saveWithNote'), label: t('saveNote'), value, confirm: t('save') })

/** The file the native side says git ignores (`not_ignored`, git_repo.rs), when that is why. */
const gitIgnores = (reason: string) => /git ignores (.+), so GladOffice keeps/s.exec(reason)?.[1]

/**
 * Why each tab's last save made no version, once told: a merge or an ignore rule lasts for many
 * saves, and a notice at every one nags.
 */
const toldUnkept = new WeakMap<Tab, Set<string>>()

/**
 * After a save: its version, with a notice when it failed; the save has succeeded anyway.
 * `keepLocal` keeps a local version, called when the folder's history got none.
 */
export function commitTabSave(
  tab: Tab,
  plan: GitSave,
  saved: OfficeFile,
  {
    keepLocal,
    ...options
  }: {
    entries?: ReadonlyMap<string, Uint8Array>
    message?: string
    note?: string
    keepLocal?: () => void
  } = {},
): Promise<string | null | undefined> {
  const git = host()
  if (!git) return Promise.resolve(undefined)
  const lang = htmlLang(currentLang())
  return queued(plan.path, async () => {
    const version = await commitSaved(git, plan.path, saved, {
      ...options,
      large: (name, size) =>
        notify(
          () => t('gitFolderLarge', { name, size: formatBytes(size, lang) }),
          false,
          undefined,
          { stay: true },
        ),
    })
    if (version) {
      toldUnkept.delete(tab)
      await keepAsFolder(git, tab, plan.path, saved)
    }
    return version
  }).catch((error: unknown) => {
    const { name } = saved
    const reason = messageForError(error)
    const ignored = gitIgnores(reason)
    if (!keepLocal || saved.bytes.byteLength > MAX_TOTAL_BYTES) {
      notify(() => t('versionKeepFailed', { name, error: reason }), true)
      return undefined
    }
    keepLocal()
    const why = `${plan.path}\n${reason}`
    const told = toldUnkept.get(tab) ?? new Set()
    if (told.has(why)) return undefined
    toldUnkept.set(tab, told.add(why))
    if (ignored === undefined) notify(() => t('gitVersionKeptHere', { name, error: reason }), true)
    // the user's own git settings: nothing to report
    else notify(() => t('gitIgnoresDocument', { path: ignored, name }), { input: true })
    return undefined
  })
}

const watched = new WeakMap<Tab, () => void>()

/**
 * Each AI edit is its own version (docs/spec/git-folder.md, AI edits): when a run that
 * changed the document ends, a tab in a git folder saves with the instruction as message.
 */
export function watchTabAiEdits(
  tab: Tab,
  session: AgentSession | undefined,
  save: (tab: Tab, message: string) => unknown,
): void {
  watched.get(tab)?.()
  watched.delete(tab)
  if (!session) return
  watched.set(
    tab,
    watchAiEdits(session, (instruction) => {
      if (tab.inGitFolder && !tab.closed) void save(tab, aiMessage(instruction))
    }),
  )
}

let outsideSave: ((tab: Tab, message: string) => unknown) | undefined
const agentName = () => pageBridge.clients.join(', ')
const outside = outsideEdits<Tab>((tab, tools) => {
  if (!tab.dirty || tab.closed) return
  // a save is under way (its note asked, its type chosen…): the edits stay pending, and only
  // that save, once it completes, covers them (`savedOutsideEdits`)
  const later = () => tools.forEach((tool) => outside.note(tab, tool))
  if (tab.saveRunning) return later()
  // checked afresh when it fires: the folder may have stopped keeping history meanwhile
  void planGitSave(tab).then((plan) => {
    if (!plan || !tab.dirty || tab.closed) return
    // a save that started during the lookup: the same
    if (tab.saveRunning) later()
    else void outsideSave?.(tab, outsideAiMessage(agentName(), tools))
  })
})

/**
 * A save of the tab completed: the outside agent's edits pending for it are in that version,
 * so they make no `AI:` version of their own later (an edit the user makes after that save
 * is the user's).
 */
export const savedOutsideEdits = (tab: Tab, seen?: number): void => outside.cancel(tab, seen)

/**
 * The outside agent's calls noted so far: what a save passes to `savedOutsideEdits` once it
 * completes, so an edit that arrived after it captured the document stays its own version.
 */
export const outsideEditsSeen = (): number => outside.seen()

/**
 * An outside agent (the bridge, MCP) changed the tab with `tool`: once its calls rest, a tab
 * in a git folder with changes saves as its own `AI:` version (docs/spec/git-folder.md).
 */
export function noteOutsideEdit(
  tab: Tab,
  tool: string,
  save: (tab: Tab, message: string) => unknown,
): void {
  outsideSave = save
  outside.note(tab, tool)
}

/** The outside agent's run on the tab ended: its pending edits become their version now. */
export const endOutsideEdits = (tab: Tab): void => outside.end(tab)

/**
 * An outside agent saved the tab itself (the CLI's `live save`: it wrote `path` and marked the
 * tab saved): a git folder there keeps the bytes the agent wrote as its `AI:` version.
 */
export async function commitOutsideSave(
  tab: Tab,
  path: string,
  file: OfficeFile,
  /** marks the tab saved: a close from then on waits for the version, as after the app's save */
  markSaved?: () => Promise<void>,
  /** `outsideEditsSeen()` when the agent took the bytes: the edits they cover, and no later one */
  seen?: number,
): Promise<void> {
  const release = holdVersions()
  const releaseLocal = holdLocalVersions()
  try {
    await markSaved?.()
    const git = host()
    if (!git) return
    const plan = await gitSavePlan(git, path).catch(() => undefined)
    if (!plan) return
    // not knowing what the bytes cover, every pending edit keeps its own version
    if (seen !== undefined) outside.cancel(tab, seen)
    await commitTabSave(tab, plan, file, {
      message: outsideAiMessage(agentName(), ['save']),
      keepLocal: () => keepVersion(tab, file),
    })
  } finally {
    releaseLocal()
    release()
  }
}

/** Stop keeping history (docs/spec/git-folder.md): saves no longer commit; the history stays. */
export async function disableGitFolder(tab: Tab): Promise<void> {
  const path = await pathOf(tab)
  if (!host() || !path) return
  await host()!.disable(path)
  mark(tab, false)
}

/** Version history in a git folder: the tab's path, or undefined outside one. */
export async function gitHistoryPath(tab: Tab): Promise<string | undefined> {
  return (await planGitSave(tab))?.path
}

export const gitVersions = (path: string): Promise<GitVersion[]> => host()!.log(path)

/**
 * A version's bytes: a single file as it is, a package folder's files packed (`packPackage`);
 * of an audio project only the files the folder reader reads: `mimetype`, `project.json` and the
 * sounds it names (a file of the user's that git tracks in the folder, or a sound it does not
 * name, is never packed: docs/spec/git-folder.md).
 */
export async function readGitVersion(path: string, version: GitVersion): Promise<Uint8Array> {
  const files = await host()!.read(path, version.id)
  const single = files.get('')
  if (single) return single
  if (packageMimetype(files) !== GLADAUDIO_MIMETYPE) return packPackage(files)
  const read = referencedMedia(files.get('project.json')).add('mimetype').add('project.json')
  return packPackage(new Map([...files].filter(([name]) => read.has(name))))
}

/**
 * What a version changed against the one before it, worded as the messages are: reading
 * only the entries the words need, of the version and (for what it removed) of its parent.
 */
export async function gitVersionSummary(
  path: string,
  name: string,
  version: GitVersion,
): Promise<string> {
  const git = host()!
  const { added, changed, removed } = await git.compare(path, version.id)
  const all = [...added, ...changed, ...removed]
  const wanted = summaryEntries(name, all)
  const gone = wanted.filter((entry) => removed.includes(entry))
  const [entries, previous] = await Promise.all([
    wanted.length ? git.read(path, version.id, wanted) : new Map<string, Uint8Array>(),
    gone.length ? git.read(path, `${version.id}^`, gone) : new Map<string, Uint8Array>(),
  ])
  return commitSummary(name, all, entries, previous)
}

/** Edit note… on a version: asks, then stores it; true when it changed. */
export async function editGitNote(path: string, version: GitVersion): Promise<boolean> {
  // a note shown cut short is never edited from that text: it would replace the whole note
  if (version.noteCut) return false
  const note = await askText({
    title: t('versionEditNote'),
    label: t('versionNote'),
    value: version.note ?? '',
    confirm: t('save'),
  })
  if (note === undefined || note.trim() === (version.note ?? '')) return false
  await host()!.setNote(path, version.id, note.trim())
  return true
}

/**
 * Restore in a git folder (Alpha; docs/spec/git-folder.md, Version history): nothing on disk
 * changes. The tab reopens on the version, unsaved, as a local Restore does (asking about
 * unsaved changes first); until a Save of it has written, each Save asks before it writes
 * (`Tab.asks`), and that save is the next version.
 */
export async function restoreGitVersion(
  tab: Tab,
  path: string,
  version: GitVersion,
  time: string,
): Promise<Tab | undefined> {
  if (!tab.file) return undefined
  const bytes = await readGitVersion(path, version)
  const next = await reopenUnsaved(tab, { ...tab.file, bytes, lastModified: version.time })
  if (next) next.asks = { ...next.asks, restoredFrom: time }
  return next
}

/**
 * Before a plain Save of a tab Restore reopened: the user confirms that the version replaces
 * the document on disk. False when declined; else the version's message, if it is a restore.
 * The mark stays until the save has written (the save clears it).
 */
export async function askRestoredSave(tab: Tab): Promise<string | undefined | false> {
  const time = tab.asks?.restoredFrom
  if (time === undefined) return undefined
  const agreed = await askConfirm({
    title: t('versionRestore'),
    message: t('gitRestoreConfirm', { name: tab.title, time }),
    confirm: t('save'),
  })
  return agreed && restoreMessage(time)
}

/**
 * Keep history in a folder…: the folder dialog, then the folder turned on when it holds the
 * document. Its first version is the document on disk as it is: turning history on writes
 * nothing (unsaved changes stay in the tab, for the user's own next save). False when
 * cancelled or refused, with the reason shown.
 */
export async function enableGitFolder(tab: Tab): Promise<boolean> {
  const git = host()
  const path = await pathOf(tab)
  if (!git || !path) return false
  const folder = await git.pickFolder(path)
  if (!folder) return false
  try {
    await git.enable(folder, path)
  } catch (error) {
    const reason = messageForError(error)
    // the native side says why (filters, the document itself…); a folder that does not
    // hold the document is worded for the tab, and is the user's own pick: no report
    const picked = reason.includes('does not hold')
    notify(
      () => (picked ? t('gitFolderPickHolder', { name: tab.title }) : reason),
      picked || gitIgnores(reason) ? { input: true } : error,
    )
    return false
  }
  mark(tab, true)
  try {
    await queued(path, () => git.commit(path, saveMessage([{ name: tab.file?.name ?? tab.title }])))
  } catch (error) {
    notify(() => t('versionKeepFailed', { name: tab.title, error: messageForError(error) }), true)
  }
  return true
}
