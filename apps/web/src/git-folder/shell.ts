// SPDX-License-Identifier: Apache-2.0
// Git folders in the shell (docs/spec/git-folder.md): the desktop app's only. Loaded when
// `platform.gitFolder` exists, by a save, a mount, an AI session or Version history.
import { type GitVersion, type OfficeFile, platform } from '@gladoffice/platform'
import { packPackage } from '@gladoffice/platform/package-folder'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import { htmlLang } from '@gladoffice/i18n'
import { currentLang, t } from '../i18n/runtime.svelte'
import { formatBytes } from '../file-kind'
import { messageForError } from '../lib/error-message'
import { notify } from '../lib/notices.svelte'
import { askClose, askConfirm, askText } from '../lib/dialogs.svelte'
import type { Tab } from '../lib/workspace/state.svelte'
import { fileMenuState, reopenTab } from '../lib/workspace/tabs'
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
import { pageBridge } from '../lib/page-bridge.svelte'

export { askNoteOnSave } from './prefs'

const host = () => platform.gitFolder
/** the tab's file on disk: its handle's path, else the path an outside agent saved it to */
const pathOf = (tab: Tab) =>
  (tab.file ? platform.files.path?.(tab.file.id) : undefined) ?? tab.agentPath
/** the save module imports this one lazily; this one imports it back on use */
const saveModule = () => import('../lib/workspace/save')

/** The tab is in a git folder, or no longer: its File menu offers Save with note… then. */
function mark(tab: Tab, inside: boolean): void {
  if (tab.inGitFolder === inside) return
  tab.inGitFolder = inside
  if (tab.mounted) tab.send({ type: 'file-menu', ...fileMenuState(tab) })
}

/**
 * Each document's version work in order (docs/spec/git-folder.md, Saving): a commit reads
 * what is on disk, so the next save's write waits for the commit before it.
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
/** settles once every version operation queued for `path` has */
const settled = (path: string) => queues.get(path) ?? Promise.resolve()

/**
 * A save's write waits for the versions queued for its destination, whatever the
 * destination turns out to be (a Save As's picked path too): `SaveOptions.beforeWrite`.
 */
export const beforeWrite = async (path: string | undefined): Promise<void> => {
  if (path) await settled(path)
}

/**
 * What the tab last read from or wrote to its document on disk, as the git layer's digest
 * (docs/spec/git-folder.md, Automatic writes): taken when the tab opens in a git folder and
 * after each of its own writes there, never from a recovery capture. The baseline of the
 * conversion's compare-and-swap and of every automatic write.
 */
const seen = new WeakMap<Tab, Promise<string | undefined>>()

/**
 * Take the baseline now: right after the tab read or wrote its document. Not awaited by a
 * save (a large package takes a moment to hash); whoever checks it waits for it.
 */
export function recordDisk(tab: Tab, path: string): Promise<string | undefined> {
  const digest =
    host()
      ?.digest(path)
      .catch(() => undefined) ?? Promise.resolve(undefined)
  seen.set(tab, digest)
  return digest
}

/** The tab opened in a git folder: its File menu row and its baseline. */
export async function noteOpened(tab: Tab): Promise<void> {
  const plan = await planGitSave(tab)
  if (plan) await recordDisk(tab, plan.path)
}

/** The baseline of a conversion; none (never recorded) means no conversion. */
export const seenDigest = async (tab: Tab): Promise<string | undefined> => seen.get(tab)

/**
 * An automatic write (an AI edit's save) goes ahead only while the disk still holds what the
 * tab last read or wrote: a newer copy another program wrote is never overwritten unasked.
 */
export async function diskUnchanged(tab: Tab, path: string): Promise<boolean> {
  const baseline = await seen.get(tab)
  if (baseline === undefined) return false
  const now = await host()
    ?.digest(path)
    .catch(() => undefined)
  return now === baseline
}

/**
 * Where the tab's next save goes in a git folder, if it is in one (and its mark); it settles
 * only once the version of the tab's previous save is made, so the write comes after it.
 */
export async function planGitSave(tab: Tab): Promise<GitSave | undefined> {
  const git = host()
  if (!git || !tab.file) return undefined
  const plan = await gitSavePlan(git, pathOf(tab), tab.file).catch(() => undefined)
  mark(tab, !!plan)
  if (plan) await settled(plan.path)
  return plan
}

/** tabs whose user kept their ZIP file this session */
const keptAsFile = new WeakSet<Tab>()

/**
 * The first save of a ZIP package in a git folder replaces the file with its folder: only
 * when the user agrees (an AI's save never converts). False keeps the file as it is.
 */
export async function confirmUnpack(tab: Tab, agent: boolean): Promise<boolean> {
  if (agent || keptAsFile.has(tab)) return false
  const name = tab.file?.name ?? tab.title
  const agreed = await askConfirm({
    title: t('gitFolderUnpack'),
    message: t('gitFolderUnpackConfirm', { name }),
    confirm: t('gitFolderUnpack'),
  })
  if (!agreed) keptAsFile.add(tab)
  return agreed
}

/** Save with note…, or every save with Settings › Ask for a note: the note, or undefined. */
export const askSaveNote = (value = ''): Promise<string | undefined> =>
  askText({ title: t('saveWithNote'), label: t('saveNote'), value, confirm: t('save') })

/** After a save: its version, with a notice when it failed; the save has succeeded anyway. */
export function commitTabSave(
  plan: GitSave,
  saved: OfficeFile,
  options: { message?: string; note?: string } = {},
): Promise<string | null | undefined> {
  const git = host()
  if (!git) return Promise.resolve(undefined)
  const lang = htmlLang(currentLang())
  return queued(plan.path, () =>
    commitSaved(git, plan.path, saved, {
      ...options,
      large: (name, size) =>
        notify(
          () => t('gitFolderLarge', { name, size: formatBytes(size, lang) }),
          false,
          undefined,
          { stay: true },
        ),
    }),
  ).catch((error: unknown) => {
    notify(() => t('versionKeepFailed', { name: saved.name, error: messageForError(error) }), true)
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
  // checked afresh when it fires: the folder may have stopped keeping history meanwhile
  void planGitSave(tab).then((plan) => {
    if (plan && tab.dirty && !tab.closed)
      void outsideSave?.(tab, outsideAiMessage(agentName(), tools))
  })
})

/**
 * A save of the tab completed: the outside agent's edits pending for it are in that version,
 * so they make no `AI:` version of their own later (an edit the user makes after that save
 * is the user's).
 */
export const savedOutsideEdits = (tab: Tab): void => outside.cancel(tab)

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
 * tab saved): a git folder there keeps that save as its `AI:` version.
 */
export async function commitOutsideSave(tab: Tab, path: string, file: OfficeFile): Promise<void> {
  const git = host()
  if (!git) return
  const plan = await gitSavePlan(git, path, file).catch(() => undefined)
  if (!plan) return
  outside.cancel(tab)
  void recordDisk(tab, plan.path)
  // the bytes the agent wrote, never a later re-read: another writer's get no `AI:` label
  await commitTabSave(plan, file, { message: outsideAiMessage(agentName(), ['save']) })
}

/** Stop keeping history (docs/spec/git-folder.md): saves no longer commit; the history stays. */
export async function disableGitFolder(tab: Tab): Promise<void> {
  const path = pathOf(tab)
  if (!host() || !path) return
  await host()!.disable(path)
  mark(tab, false)
}

/** Version history in a git folder: the tab's path, or undefined outside one. */
export async function gitHistoryPath(tab: Tab): Promise<string | undefined> {
  return (await planGitSave(tab))?.path
}

export const gitVersions = (path: string): Promise<GitVersion[]> => host()!.log(path)

/** A version's bytes: a single file as it is, a package folder's files packed (`packPackage`). */
export async function readGitVersion(path: string, version: GitVersion): Promise<Uint8Array> {
  const files = await host()!.read(path, version.id)
  return files.get('') ?? packPackage(files)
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
 * Restore in a git folder (docs/spec/git-folder.md, Version history): unsaved changes are
 * saved or discarded first, as closing asks; the user confirms that the document on disk is
 * replaced. At the moment of the write the tab must be as it was then (no edit since, by the
 * user or an agent), or nothing is replaced. The native side keeps what is on disk as a
 * version, replaces it only while it is still exactly that, and commits the restore; only
 * after that does the tab reopen on the version.
 */
export async function restoreGitVersion(
  tab: Tab,
  path: string,
  version: GitVersion,
  time: string,
): Promise<Tab | undefined> {
  const git = host()
  const own = tab.file
  if (!git || !own) return undefined
  let discarded = false
  if (tab.dirty) {
    const answer = await askClose(tab.title, tab.kind)
    if (answer === 'cancel') return undefined
    if (answer === 'save' && !(await (await saveModule()).saveTab(tab))) return undefined
    discarded = answer === 'discard'
  }
  const generation = tab.generation
  const agreed = await askConfirm({
    title: t('versionRestore'),
    message: t('gitRestoreConfirm', { name: tab.title, time }),
    confirm: t('versionRestore'),
  })
  if (!agreed) return undefined
  const files = await host()!.read(path, version.id)
  const single = files.get('')
  // a version kept in the other form (before or after the first folder save): Preview it
  if (!single !== (own.form === 'folder')) throw new Error(t('gitRestoreOtherForm'))
  const bytes = single ?? packPackage(files)
  const unchanged = () => !tab.closed && tab.generation === generation && (discarded || !tab.dirty)
  const warning = await queued(path, async () => {
    // the final moment: an edit since the user confirmed stops the restore
    if (!unchanged()) throw new Error(t('gitChangedMeanwhile', { name: tab.title }))
    return git.restore(path, version.id, saveMessage([{ name: own.name }]), restoreMessage(time))
  })
  // the version is on disk now (what it replaced is in history and in its backup): the
  // stored copy and the tab follow it, and a failed commit of the restore is said, not hidden
  if (warning) notify(() => warning, true)
  const restored = { ...own, bytes, lastModified: Date.now() }
  await platform.files.remember?.(restored).catch(() => undefined)
  // an edit that arrived during the write is not in the version: closing asks about it
  const next = await reopenTab(tab, tab.kind, restored, false, unchanged())
  if (next) {
    next.inGitFolder = true
    void recordDisk(next, path)
  }
  return next
}

/**
 * Keep history in a folder…: the folder dialog, then the folder turned on when it holds the
 * document. Its first version is the document on disk as it is: turning history on writes
 * nothing (unsaved changes stay in the tab, for the user's own next save). False when
 * cancelled or refused, with the reason shown.
 */
export async function enableGitFolder(tab: Tab): Promise<boolean> {
  const git = host()
  const path = pathOf(tab)
  if (!git || !path) return false
  const folder = await git.pickFolder()
  if (!folder) return false
  try {
    await git.enable(folder, path)
  } catch (error) {
    const reason = messageForError(error)
    // the native side says why (filters, the document itself…); a folder that does not
    // hold the document is worded for the tab
    notify(
      () =>
        reason.includes('does not hold') ? t('gitFolderPickHolder', { name: tab.title }) : reason,
      true,
    )
    return false
  }
  mark(tab, true)
  try {
    await queued(path, () => git.commit(path, saveMessage([{ name: tab.file?.name ?? tab.title }])))
  } catch (error) {
    notify(() => t('versionKeepFailed', { name: tab.title, error: messageForError(error) }), true)
  }
  void recordDisk(tab, path)
  return true
}
