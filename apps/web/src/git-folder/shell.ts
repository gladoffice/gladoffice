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
import { askText } from '../lib/dialogs.svelte'
import type { Tab } from '../lib/workspace/state.svelte'
import { fileMenuState, reopenTab } from '../lib/workspace/tabs'
import { type GitSave, commitSaved, gitSavePlan } from './commit'
import { aiMessage, commitSummary, outsideAiMessage, restoreMessage } from './messages'
import { outsideEdits, watchAiEdits } from './ai-commits'
import { pageBridge } from '../lib/page-bridge.svelte'

export { askNoteOnSave } from './prefs'

const host = () => platform.gitFolder
const pathOf = (tab: Tab) => (tab.file ? platform.files.path?.(tab.file.id) : undefined)

/** The tab is in a git folder, or no longer: its File menu offers Save with note… then. */
function mark(tab: Tab, inside: boolean): void {
  if (tab.inGitFolder === inside) return
  tab.inGitFolder = inside
  if (tab.mounted) tab.send({ type: 'file-menu', ...fileMenuState(tab) })
}

/** Where the tab's next save goes in a git folder, if it is in one (and its mark). */
export async function planGitSave(tab: Tab): Promise<GitSave | undefined> {
  const git = host()
  if (!git || !tab.file) return undefined
  const plan = await gitSavePlan(git, pathOf(tab), tab.file).catch(() => undefined)
  mark(tab, !!plan)
  return plan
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
  return commitSaved(git, plan.path, saved, {
    ...options,
    large: (name, size) =>
      notify(() => t('gitFolderLarge', { name, size: formatBytes(size, lang) }), false, undefined, {
        stay: true,
      }),
  }).catch((error: unknown) => {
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
const outside = outsideEdits<Tab>((tab, tools) => {
  if (tab.inGitFolder && tab.dirty && !tab.closed)
    void outsideSave?.(tab, outsideAiMessage(pageBridge.clients.join(', '), tools))
})

/**
 * An outside agent (the bridge, MCP) called `tool` on the tab: once its calls rest, a tab in
 * a git folder with changes saves as its own `AI:` version (docs/spec/git-folder.md, AI edits).
 */
export function noteOutsideEdit(
  tab: Tab,
  tool: string,
  save: (tab: Tab, message: string) => unknown,
): void {
  outsideSave = save
  outside(tab, tool)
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

/** What a version changed against the one before it, worded as the messages are. */
export async function gitVersionSummary(
  path: string,
  name: string,
  version: GitVersion,
): Promise<string> {
  const git = host()!
  const { added, changed, removed } = await git.compare(path, version.id)
  const entries = await git.read(path, version.id)
  return commitSummary(name, [...added, ...changed, ...removed], entries)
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
 * Restore in a git folder: the tab reopens on the version (asking about unsaved changes
 * first), which is written and committed at once as `Restore to <time> version`.
 */
export async function restoreGitVersion(
  tab: Tab,
  path: string,
  version: GitVersion,
  time: string,
): Promise<Tab | undefined> {
  const own = tab.file
  if (!own) return undefined
  const bytes = await readGitVersion(path, version)
  const next = await reopenTab(tab, tab.kind, { ...own, bytes, lastModified: version.time })
  if (!next || next === tab) return next
  const saved = await platform.files.save({ ...own, bytes })
  next.file = saved
  next.inGitFolder = true
  await commitTabSave({ path, unpack: false }, saved, { message: restoreMessage(time) })
  return next
}

/**
 * Keep history in a folder…: the folder dialog, then the folder turned on when it holds the
 * document; the tab is saved at once, so its first version is listed. False when cancelled.
 */
export async function enableGitFolder(tab: Tab): Promise<boolean> {
  const git = host()
  const path = pathOf(tab)
  if (!git || !path) return false
  const folder = await git.pickFolder()
  if (!folder) return false
  try {
    await git.enable(folder, path)
  } catch {
    notify(() => t('gitFolderPickHolder', { name: tab.title }), true)
    return false
  }
  mark(tab, true)
  // the save module imports this one lazily; this one imports it back on use
  const { saveTab } = await import('../lib/workspace/save')
  return saveTab(tab)
}
