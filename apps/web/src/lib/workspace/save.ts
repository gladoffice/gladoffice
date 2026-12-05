// SPDX-License-Identifier: Apache-2.0
// Captures, recovery copies, exports and saving a tab.
import { BackgroundCaptureDeferred } from '../../capture-state'
import {
  type EditorCapture,
  type EditorKind,
  type ExportMethod,
  type OfficeFile,
  PlatformError,
  type SaveFormat,
  type SaveOptions,
  SavePersistenceError,
  type SaveResult,
  isPlatformCancellation,
  platform,
} from '@gladoffice/platform'
import { Tab, linkedTabs, requests, scheduleSession, setAsksWhere, workspace } from './state.svelte'
import type { FontEmbedSetting, FontEmbedState } from '@gladoffice/platform/font-embed'
import { type SaveFontsChoice, askGesture, askSaveFormat, askSaveGesture } from '../dialogs.svelte'
import {
  currentSaveFormat,
  fontEmbedStateFrom,
  needsFreshSaveGesture,
  needsSaveFormatChoice,
} from '../../save-intent'
import { fileNameFor, firstSaveStem } from '../../doc-name'
import { scheduleIdle, whenInputRests } from '../../idle'
import { isViewer } from '../../file-kind'
import { messageForError } from '../error-message'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { notify } from '../notices.svelte'
import { refreshRecent } from './recent'
import { reopenTab } from './tabs'
import { t } from '../../i18n/runtime.svelte'

/** A capture fails after 120 s without an answer or a progress report from the editor. */
export function armCaptureTimeout(requestId: string): void {
  const request = requests.get(requestId)
  if (!request) return
  clearTimeout(request.timer)
  request.timer = window.setTimeout(() => {
    requests.delete(requestId)
    // a Save's capture may still answer, and its host keep it in place of the one named
    if (request.kept) mayAnswer(request.tabId).add(requestId)
    request.reject(new Error(t('editorTimeout')))
  }, 120_000)
}

/** A capture the shell took: its bytes and what the tab was when it was asked for. */
interface TakenCapture {
  /** the capture, without the editor's counter (`revision`), which no file keeps */
  file: Omit<EditorCapture, 'revision'>
  /** the `serialize` request id: the capture's id, never found from its bytes */
  token: string
  /** the shell's count of the tab's changes when the capture was asked for */
  generation: number
  /** the editor's change counter the capture holds, when the editor keeps one */
  revision?: number
  /** the changes the shell had made itself (`Tab.shellChanges`) */
  shellChanges: number
}

/**
 * Nothing changed the tab since its capture `taken`: the editor's counter is still the
 * capture's (docs/spec/agent-rpc.md, One save contract), or, for an editor that keeps none,
 * no change was reported since it was asked for.
 */
export function unchangedSince(tab: Tab, taken: TakenCapture): boolean {
  if (tab.shellChanges !== taken.shellChanges) return false
  return taken.revision !== undefined
    ? tab.editorRevision === taken.revision
    : tab.generation === taken.generation
}

/**
 * Each tab's last capture for a Save (not a recovery copy's nor one for elsewhere), by
 * request id, while the shell is certain its editor's host keeps that capture's bytes
 * (`createCaptureKeeper`, one at most); a capture the shell gave up on that answers late
 * ends the certainty.
 */
const keptCaptures = new WeakMap<Tab, string>()
/** by tab id: the Save captures the shell gave up on (a timeout) that have not answered yet */
const unanswered = new Map<string, Set<string>>()
function mayAnswer(tabId: string): Set<string> {
  let ids = unanswered.get(tabId)
  if (!ids) unanswered.set(tabId, (ids = new Set()))
  return ids
}

/** A capture the shell no longer waits for answered (a timeout): its host may keep it now. */
export function lateCapture(tab: Tab, requestId: string): void {
  keptCaptures.delete(tab)
  const ids = unanswered.get(tab.id)
  ids?.delete(requestId)
  if (ids && !ids.size) unanswered.delete(tab.id)
  // nothing will name it: its host lets its bytes go at once
  tab.send({ type: 'release-capture', capture: requestId })
}

/** A closed tab's capture bookkeeping goes with it. */
export function forgetCaptures(tab: Tab): void {
  unanswered.delete(tab.id)
  keptCaptures.delete(tab)
}

/** The tab's editor's host keeps the bytes of capture `token`, for certain. */
function hostKeeps(tab: Tab, token: string): boolean {
  if (keptCaptures.get(tab) !== token || unanswered.has(tab.id)) return false
  for (const request of requests.values())
    if (request.tabId === tab.id && request.kept) return false
  return true
}

/**
 * The Save capture `taken` is not one the shell will name (a cancelled picker, a failed or
 * copy save, a tab that reopens): its host frees the bytes, so it keeps none it will not use.
 */
export function releaseCapture(tab: Tab, taken: TakenCapture | undefined): void {
  if (!taken || keptCaptures.get(tab) !== taken.token) return
  keptCaptures.delete(tab)
  tab.send({ type: 'release-capture', capture: taken.token })
}

/**
 * The `saved` message for `written`, the file the shell wrote from its capture `taken`, with
 * the editor's counter that capture holds: the bytes stay out, the message naming the
 * capture, only when the host certainly still keeps them, and it hands them over once
 * (docs/spec/quality.md, Saves and opens off the page). None while a change the shell made
 * itself since the capture keeps the tab unsaved (a linked tab whose host closed): the
 * editor would take the save for its own and show it saved.
 */
export function savedMessage(tab: Tab, taken: TakenCapture, written: OfficeFile, clean: boolean) {
  if (tab.shellChanges !== taken.shellChanges) return undefined
  const revision = taken.revision !== undefined ? { revision: taken.revision } : {}
  if (!hostKeeps(tab, taken.token))
    return { type: 'saved', file: written, clean, ...revision } as const
  keptCaptures.delete(tab)
  const { bytes: _bytes, ...meta } = written
  return { type: 'saved', file: meta, capture: taken.token, clean, ...revision } as const
}

/**
 * A save of the tab landed, written from its capture `taken`: it is clean only if nothing
 * changed the tab since. Called after the save's last await, so an edit reported during
 * the save keeps the tab unsaved (docs/spec/agent-rpc.md, One save contract).
 */
export function settleSaved(tab: Tab, taken: TakenCapture): void {
  tab.dirty = !unchangedSince(tab, taken)
}

/** One capture at a time per tab: recovery copies queue, and a save pauses that queue. */
export function serialize(
  tab: Tab,
  background = false,
  format?: string,
  agent = false,
  /** the font embedding Save As chose (docs/spec/font-embedding.md, 2) */
  fonts?: FontEmbedSetting,
  /** bytes for elsewhere, not the tab's file: the editor leaves an open dialog alone */
  copy = false,
): Promise<TakenCapture> {
  if (!tab.mounted || !tab.channel || tab.closed)
    return Promise.reject(new Error(t('editorNotReady')))
  const requestId = crypto.randomUUID()
  const asked = { token: requestId, generation: tab.generation, shellChanges: tab.shellChanges }
  // the host keeps a Save's capture, never a recovery copy's or one for elsewhere
  const kept = !background && !copy
  return new Promise<TakenCapture>((resolve, reject) => {
    const resolved = (captured: OfficeFile) => {
      if (kept) keptCaptures.set(tab, requestId)
      const { revision, ...file } = captured as EditorCapture
      resolve({ ...asked, file, ...(typeof revision === 'number' ? { revision } : {}) })
    }
    requests.set(requestId, {
      tabId: tab.id,
      resolve: resolved,
      reject,
      timer: 0,
      background,
      kept,
    })
    armCaptureTimeout(requestId)
    tab.send({
      type: 'serialize',
      requestId,
      background,
      ...(format ? { format } : {}),
      ...(agent ? { agent } : {}),
      ...(fonts ? { fonts } : {}),
      ...(copy ? { copy } : {}),
    })
  })
}

/** the open font embedding requests (`font-embedding`), by request id */
const fontRequests = new Map<string, { tabId: string; done(state?: FontEmbedState): void }>()

/**
 * The tab's fonts and their embedding, for Save As's Embed fonts row
 * (docs/spec/font-embedding.md, 2): undefined when the editor has none, gives a malformed
 * answer or none within 30 s.
 */
export function askFontEmbedding(tab: Tab): Promise<FontEmbedState | undefined> {
  if (!tab.mounted || !tab.channel || tab.closed) return Promise.resolve(undefined)
  const requestId = crypto.randomUUID()
  return new Promise((resolve) => {
    const done = (state?: FontEmbedState) => {
      clearTimeout(timer)
      fontRequests.delete(requestId)
      resolve(state)
    }
    const timer = setTimeout(done, 30_000)
    fontRequests.set(requestId, { tabId: tab.id, done })
    tab.send({ type: 'font-embedding', requestId })
  })
}

/** An editor's answer to `font-embedding`, checked: only the asking tab's counts. */
export function fontEmbeddingAnswer(tab: Tab, requestId: string, state: unknown): void {
  const request = fontRequests.get(requestId)
  if (request?.tabId === tab.id) request.done(fontEmbedStateFrom(state))
}

/**
 * The tab shows its recovery copy: that copy is its last one, so it is captured again only
 * after an edit (docs/spec/quality.md, Recovery copies).
 */
export function restoredFrom(tab: Tab, recovery: OfficeFile): void {
  tab.recoveryFile = recovery
  tab.copiedGeneration = tab.generation
}

/** @public tests reach it through `typeof import()` */
export function autosave(tab: Tab): Promise<void> {
  // a viewer never edits its file: nothing to recover (docs/spec/viewers.md)
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning || isViewer(tab.kind))
    return Promise.resolve()
  // a read-only tab never replaces the editing window's newer copy with its own older one
  // (docs/spec/shell.md, Same file in several windows)
  if (tab.openElsewhere && !unsavedEdit(tab)) return Promise.resolve()
  return tab.recovery.run(() => persistRecovery(tab))
}

/** The tab has an edit its last recovery copy does not hold. */
export const unsavedEdit = (tab: Tab): boolean =>
  tab.dirty && tab.generation !== tab.copiedGeneration

/** A recovery copy waits for input to rest at most this long (docs/spec/quality.md). */
const RECOVERY_MAX_WAIT_MS = 15_000
/** tabs whose recovery copy waits for input to rest, with what must still hold when it may run */
const resting = new Map<Tab, () => boolean>()

/**
 * A recovery copy once input rests, in idle time (docs/spec/quality.md, Recovery copies):
 * a capture of a large document is a long task, so it never runs into typing or a drag,
 * and never waits more than 15 s. It runs only if `wanted` (or a later request's) still holds.
 */
export function autosaveWhenIdle(tab: Tab, wanted: () => boolean): void {
  const earlier = resting.get(tab)
  resting.set(tab, earlier ? () => earlier() || wanted() : wanted)
  if (earlier) return
  void whenInputRests(RECOVERY_MAX_WAIT_MS).then(() =>
    scheduleIdle(() => {
      const still = resting.get(tab)
      resting.delete(tab)
      if (still?.()) void autosave(tab)
    }, 1000),
  )
}

async function persistRecovery(tab: Tab): Promise<void> {
  try {
    const generation = tab.generation
    const { file } = await serialize(tab, true)
    if (tab.closed) return
    await platform.autosave.put(file)
    tab.recoveryFile = file
    tab.copiedGeneration = generation
    // what the tab edits, by its id (the lock, the session, Try again); never a file of its
    // own: only an opened or saved file sets `hasOwnFile`
    tab.file = file
    tab.lastAutosaveError = undefined
    scheduleSession()
  } catch (error) {
    // an editor that cannot capture now (busy, or edits still landing) is asked again later
    if (error instanceof BackgroundCaptureDeferred || isPlatformCancellation(error)) return
    const message = messageForError(error)
    if (message !== tab.lastAutosaveError)
      notify(() => t('recoveryFailed', { name: tab.title, error: message }), true)
    tab.lastAutosaveError = message
  }
}

/** What a finished save says: written, downloaded, or downloaded because the picker failed. */
function savedNotice(result: SaveResult | undefined, name: string): string {
  if (result?.pickerFailed) return t('pickerFailedDownload', { name })
  return result?.method === 'download'
    ? t('downloadStartedFor', { name })
    : t('savedName', { name })
}

function saveWithUserGesture(
  file: OfficeFile,
  options: SaveOptions,
  signal?: AbortSignal,
  kind?: string,
): Promise<OfficeFile> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.save(file, options)
  // the "ready to save" prompt waits for the user, as the picker does
  options.onPick?.()
  return askSaveGesture(file, options, signal, kind)
}

function exportWithUserGesture(file: OfficeFile, signal?: AbortSignal): Promise<ExportMethod> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.export(file)
  return askGesture(file.name, () => platform.files.export(file), signal)
}

/**
 * An editor's export, written by the shell (docs/spec/shell.md, Exports): true when
 * written, false when the user closed the dialog; never a save or a recent file.
 * `signal` closes the "ready to save" prompt (an AI export the user stopped).
 */
export async function exportFromEditor(file: OfficeFile, signal?: AbortSignal): Promise<boolean> {
  try {
    const method = await exportWithUserGesture(file, signal)
    notify(
      method === 'picker-failed'
        ? t('pickerFailedDownload', { name: file.name })
        : method === 'download'
          ? t('downloadStartedFor', { name: file.name })
          : t('savedName', { name: file.name }),
    )
    return true
  } catch (error) {
    if (isPlatformCancellation(error)) return false
    // in the UI language, as an island's export failure (a wrong extension, a denied write)
    throw new Error(messageForError(error), { cause: error })
  }
}

/** An island's export: the shell writes it and tells the editor how it went. */
export async function exportForTab(tab: Tab, requestId: string, file: OfficeFile): Promise<void> {
  try {
    const saved = await exportFromEditor(file)
    tab.send({ type: 'exported', requestId, outcome: saved ? 'saved' : 'canceled' })
  } catch (error) {
    tab.send({ type: 'exported', requestId, outcome: 'failed', message: messageForError(error) })
  }
}

/**
 * Remove the recovery copy this tab wrote or opened, only while it is still that copy:
 * another window may have replaced it with newer work. A failure is reported, never thrown.
 */
export async function removeOwnRecovery(tab: Tab): Promise<void> {
  const own = tab.recoveryFile
  if (!own) return
  try {
    await platform.autosave.remove(own.id, own)
    if (tab.recoveryFile === own) tab.recoveryFile = undefined
  } catch (error) {
    notify(() => t('removeRecoveryFailed', { error: messageForError(error) }), true)
  }
}

/**
 * The stored copy a tab's save replaces, read before the save writes it: a file's first
 * version keeps it, so the document as opened can come back (docs/spec/version-history.md).
 */
function replacedCopy(tab: Tab): Promise<OfficeFile | undefined> | undefined {
  const id = tab.file?.id
  if (!id || tab.versionKept === id) return undefined
  // a first record that failed: its copy, as the file now holds the failed save's bytes
  if (tab.firstReplaced?.fileId === id) return tab.firstReplaced.copy
  const copy = Promise.resolve()
    .then(() => platform.files.get(id))
    .catch(() => undefined)
  tab.firstReplaced = { fileId: id, copy }
  return copy
}

/**
 * Keep the saved file as a version, after the save: it never waits for this. A browser with
 * no local storage at all is told so by recovery already, so only another failure is shown.
 */
function keepVersion(tab: Tab, saved: OfficeFile, replaced?: Promise<OfficeFile | undefined>) {
  void import('../../versions/store')
    .then(({ versionStore }) => versionStore().record(saved, replaced))
    .then(() => {
      tab.versionKept = saved.id
      if (tab.firstReplaced?.fileId === saved.id) tab.firstReplaced = undefined
    })
    .catch((error: unknown) => {
      if (error instanceof PlatformError && error.code === 'storage-unavailable') return
      notify(
        () => t('versionKeepFailed', { name: saved.name, error: messageForError(error) }),
        true,
      )
    })
}

/** kinds whose Save As in another format writes a copy (owner decision, 2026-11-13) */
const KEEPS_DOCUMENT = new Set<EditorKind>(['image', 'audio', 'music'])

/** The tab's Save As format now: its file's, else the editor's first (default) one. */
export function currentTabFormat(tab: Tab): SaveFormat | undefined {
  // an unsaved document is in the editor's first (default) format; an editor that
  // opened its file as a copy in another format (Sheets' .xlsx of an .xls) names it
  return (
    tab.saveFormats &&
    (currentSaveFormat(tab.saveFormats, tab.title, tab.file?.form) ??
      currentSaveFormat(tab.saveFormats, tab.file?.name, tab.file?.form) ??
      tab.saveFormats[0])
  )
}

/**
 * Save the tab. `format` (a Save As format id) is chosen without the type dialog and
 * `signal` closes a "ready to save" prompt: both for the workspace control
 * (docs/spec/agent-rpc.md, Workspace control). `preselect` (a format id) only starts the type
 * dialog on that type, as a command search entry "Save as <type>" asks (docs/spec/shell.md,
 * Save as type); an id the tab does not offer leaves the dialog on the file's own type.
 */
export async function saveTab(
  tab: Tab,
  saveAs = false,
  options: {
    format?: string
    preselect?: string
    signal?: AbortSignal
    agent?: boolean
    /** Save with note…: ask for the version's note (docs/spec/git-folder.md) */
    askNote?: boolean
    /** the version's whole message in a git folder (an AI edit's) */
    message?: string
    /** the file this save wrote, its own copy included (an agent's answer names it) */
    onWritten?: (written: { name: string; method?: SaveResult['method'] }) => void
  } = {},
): Promise<boolean> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning) return false
  // the file is edited in another window: Edit here first (shell.md, Same file in several windows)
  if (tab.openElsewhere) {
    notify(() => t('openElsewhereSaveBlocked', { name: tab.title }), true)
    return false
  }
  // a linked tab's Save writes back into its host (docs/spec/shell.md, Linked tabs)
  // (never a newer GladOffice's file, which asks where first: editor.ts, keepNewerFile)
  if (tab.link && !saveAs && !tab.saveAsFirst && !tab.asksWhere) {
    // busy before the first await, so a second save of the tab meanwhile does nothing: one
    // save per tab at a time (agent-rpc.md, A capture is a copy)
    tab.saving = true
    let linked: Awaited<ReturnType<typeof linkedTabs>>
    try {
      linked = await linkedTabs()
    } finally {
      tab.saving = false
    }
    // its body sets the flag again before it awaits anything
    return linked.saveLinked(tab)
  }
  // a viewer's Save is Save As: it only converts (docs/spec/viewers.md, The viewer frame)
  const viewer = isViewer(tab.kind)
  if (viewer) saveAs = true
  // a viewer with no format to convert to (the hex viewer) has nothing to save
  if (viewer && !tab.saveFormats?.length) return false
  // what this save replaces, read before it is written (docs/spec/version-history.md)
  const replaced = viewer ? undefined : replacedCopy(tab)
  // the user chooses (no ring) or the shell works (the ring); either blocks another save
  const choosing = (open: boolean) => {
    tab.saveOpen = open
    tab.saving = !open
  }
  choosing(true)
  let reopen: { file: OfficeFile; taken: TakenCapture; reopened: () => void } | undefined
  let taken: TakenCapture | undefined
  try {
    // Save As › Save as type: chosen before the editor serializes (docs/spec/shell.md)
    const current = currentTabFormat(tab)
    // the Embed fonts row of a format that embeds fonts (docs/spec/font-embedding.md, 2);
    // unchanged, or for an AI's save, the stored setting holds
    let fonts: FontEmbedSetting | undefined
    const preselected = tab.saveFormats?.find((entry) => entry.id === options.preselect) ?? current
    const fontsChoice: SaveFontsChoice | undefined =
      !options.agent && tab.saveFormats?.some((entry) => entry.fonts)
        ? { state: () => askFontEmbedding(tab), choose: (setting) => (fonts = setting) }
        : undefined
    const format = options.format
      ? tab.saveFormats?.find((entry) => entry.id === options.format)
      : viewer || needsSaveFormatChoice(saveAs, tab.saveFormats, options.agent)
        ? await (fontsChoice
            ? askSaveFormat(tab.title, tab.saveFormats!, preselected, tab.kind, fontsChoice)
            : askSaveFormat(tab.title, tab.saveFormats!, preselected, tab.kind))
        : undefined
    // a save in a git folder is a version there, maybe with a note (git-folder.md); a plain
    // Save plans it now, any save commits where it went
    const git = !viewer && platform.gitFolder ? await import('../../git-folder/shell') : undefined
    // the tab's file in a git folder, looked up afresh (never a cached mark)
    const here = tab.file ? await git?.planGitSave(tab) : undefined
    const plan = !saveAs && !format ? here : undefined
    // an AI edit's version is made only in a git folder: never an AI save outside one
    if (options.message !== undefined && !plan) return false
    // a version Restore reopened replaces the file on disk only when the user agrees
    const restored = plan ? await git!.askRestoredSave(tab) : undefined
    if (restored === false) return false
    const asksNote =
      options.askNote || (!options.agent && options.message === undefined && git?.askNoteOnSave())
    const note = plan && asksNote ? await git!.askSaveNote() : undefined
    if (plan && asksNote && note === undefined) return false
    // waits for a recovery capture in flight
    await tab.recovery.pause()
    choosing(false)
    // the tab's busy ring paints before the editor starts its capture
    await nextPaint()
    // a copy or the tab's own file, decided before the editor is asked for anything: a
    // copy's capture is one for elsewhere, which never cancels the editor's open dialog
    const copies = (target?: SaveFormat) => {
      const changed = !!target && !!current && target.id !== current.id
      // Image, Audio and Music keep their document: another format is written as a copy,
      // unless the tab has no file of its own yet (a library piece, a template, a duplicate:
      // docs/spec/shell.md, Save as type)
      const keeps = changed && KEEPS_DOCUMENT.has(tab.kind)
      // in a git folder, Save As to the same package's other form (its ZIP file, its
      // folder: one extension, one with `folder`) is a copy that makes no version
      // (git-folder.md, Opening); another format is an ordinary Save As
      const otherForm =
        !!here &&
        !!target &&
        !!current &&
        !!target.folder !== !!current.folder &&
        target.extensions[0] === current.extensions[0]
      const copy = viewer || !!target?.export || otherForm || (keeps && tab.hasOwnFile)
      return { changed, keeps, copy }
    }
    const decided = copies(format)
    taken = await serialize(tab, false, format?.id, options.agent, fonts, decided.copy)
    // what a Save As in another format changed, in the user's language; not file data
    const { notices = [], saveAsFormat, firstTitle, ...file } = taken.file
    // A loss warning inside the editor can choose another advertised format (Sheets' "Save
    // as .xlsx" for a CSV): the format the user chose last decides copy or the tab's file
    const target = saveAsFormat
      ? tab.saveFormats?.find((entry) => entry.id === saveAsFormat)
      : format
    const { changed: changedFormat, keeps, copy } = copies(target)
    // another format: the tab now edits the saved file, reopened in its place (decided
    // once the save's last step is over, in `finally`); its editor keeps the old format,
    // so it is told nothing
    const reopens = changedFormat && !keeps && !copy
    // a copy is stored under its own id, never over the tab's file (docs/spec/shell.md); so
    // is another format's file, which the tab takes only once its save is confirmed and no
    // edit kept it from reopening: the tab's file never names the new one's place on disk
    const written = copy || reopens ? { ...file, id: crypto.randomUUID() } : file
    // a package folder's entries as its writer left them: this save's version holds them
    let entries: ReadonlyMap<string, Uint8Array> | undefined
    // written but not kept in the browser's storage (a full IndexedDB): not confirmed, so
    // the tab keeps its file and its edit, and its next Save asks where (agent-rpc.md, A
    // capture is a copy); the platform rebinds no handle
    const unconfirmed = () => {
      if (!copy) setAsksWhere(tab)
    }
    const saved = await saveWithUserGesture(
      // a tab the user named saves under its name (docs/spec/shell.md, Tabs › Names); one
      // still on its default name suggests its first page's title (First save suggests…)
      tab.renamed
        ? { ...written, name: fileNameFor(tab.title, file.name, tab.named) }
        : firstTitle !== undefined && !tab.named && !tab.fromFile
          ? {
              ...written,
              name: fileNameFor(firstSaveStem(firstTitle) || tab.title, file.name, false),
            }
          : written,
      {
        saveAs: saveAs || tab.saveAsFirst || tab.asksWhere || !!changedFormat,
        ...(target ? { extensions: target.extensions } : {}),
        // a package written as a folder (docs/spec/gladdoc.md, Folder form)
        ...(target?.folder ? { folder: true } : {}),
        ...(git && !copy ? { onEntries: (written) => (entries = written) } : {}),
        onPick: () => choosing(true),
        onWrite: () => choosing(false),
      },
      options.signal,
      tab.kind,
    ).catch((error: unknown) => {
      if (error instanceof SavePersistenceError) unconfirmed()
      throw error
    })
    const result = platform.files.lastSaveResult(saved.id)
    options.onWritten?.({ name: saved.name, ...(result ? { method: result.method } : {}) })
    if (copy) {
      // the converted file is written like a cross-format Save As, and the tab stays on
      // the file it opened (a viewer's; an export format's, such as an icon too small to
      // hold the picture: docs/spec/image-editor.md, ICO out; a media editor's copy)
      notify(savedNotice(result, saved.name))
      for (const notice of notices) notify(notice)
      void refreshRecent()
      return true
    }
    // in a git folder the version is a commit, not a copy on this device (git-folder.md):
    // the folder of where the save went, a Save As's destination included, looked up before
    // the tab changes at all
    const landed = git ? await git.planGitSave(tab, saved) : undefined
    // the written file's version, whatever the tab does next
    if (git && landed) {
      const message = options.message ?? restored
      void git.commitTabSave(landed, saved, {
        ...(entries ? { entries } : {}),
        ...(message !== undefined ? { message } : {}),
        ...(note ? { note } : {}),
      })
    } else keepVersion(tab, saved, replaced)
    notify(savedNotice(result, saved.name))
    for (const notice of notices) notify(notice)
    void refreshRecent()
    // another format: the tab is left exactly as it is until `finally` has reopened it on
    // the saved file, after the last question closing it asks (agent-rpc.md, One save
    // contract: one commit point)
    if (reopens) {
      // an outside agent's pending edits are in this version once the tab is on it
      reopen = { file: saved, taken, reopened: () => git?.savedOutsideEdits(tab) }
      return true
    }
    // This tab's recovery copies predate this save (the queue is paused), so its last
    // one may not come back over the saved file; an edit made since is copied again in
    // `finally`. A copy another window wrote since is newer work and stays. The save's
    // last await: everything after it changes the tab at once.
    if (unchangedSince(tab, taken)) await removeOwnRecovery(tab)
    // a version Restore reopened is written: later saves are ordinary ones
    tab.restoredFrom = undefined
    tab.saveAsFirst = false
    tab.asksWhere = false
    tab.hasOwnFile = true
    tab.file = saved
    tab.title = saved.name
    tab.named = true
    // the app saved it somewhere of its own: the outside tool's path is not this file's now
    tab.agentPath = undefined
    settleSaved(tab, taken)
    tab.saveMethod = result?.method
    // the saved file holds the capture's bytes, which its editor still has
    const told = savedMessage(tab, taken, saved, !tab.dirty)
    if (told) tab.send(told)
    if (git) {
      git.markGitFolder(tab, !!landed)
      // an outside agent's pending edits are in this version now
      git.savedOutsideEdits(tab)
    }
    scheduleSession()
    return true
  } catch (error) {
    if (error instanceof SavePersistenceError) notifyUnkept(error)
    else if (!isPlatformCancellation(error))
      notify(() => t('saveFailed', { name: tab.title, error: messageForError(error) }), true)
    return false
  } finally {
    tab.saveOpen = false
    tab.saving = false
    // a capture this save did not name (cancelled, failed, a copy, a reopen) is let go
    releaseCapture(tab, taken)
    tab.recovery.resume()
    // another format reopens the tab on the saved file only if nothing was edited since its
    // capture, up to the save's last step; otherwise the written file is a copy: the tab
    // keeps its own file, name and edit, which its editor still has, and the next Save asks
    if (reopen && !unchangedSince(tab, reopen.taken)) {
      tab.dirty = true
      setAsksWhere(tab)
      reopen = undefined
    }
    if (reopen) {
      // what the tab held is in the saved file: it closes without asking about it (its
      // recovery copy goes once it closes) and reopens on that file. A question closing it
      // asks (a linked tab's unsaved changes) that is cancelled, or an edit made meanwhile,
      // leaves it as it was: unsaved, its recovery copy and outside edits kept
      const { file, taken: capture, reopened } = reopen
      const still = () => unchangedSince(tab, capture)
      void reopenTab(tab, tab.kind, file, true, { carried: true, canClose: still }).then((next) => {
        if (next) return reopened()
        if (tab.closed) return
        if (!still()) setAsksWhere(tab)
        returnFocus(tab)
      })
    } else {
      if (tab.dirty && !tab.closed) void autosave(tab)
      returnFocus(tab)
    }
  }
}

/** A save written, but not kept in the browser's storage: the warning to keep the tab open. */
function notifyUnkept(error: SavePersistenceError): void {
  notify(
    () =>
      t(error.result.method === 'download' ? 'downloadedButNoRecovery' : 'savedButNoRecovery', {
        error: messageForError(error),
      }),
    true,
  )
}

/**
 * The shell's dialogs and the file picker can leave the focus on the page's body (Docs and
 * Sheets after Save As), or, in Firefox, on the editor's frame with the body of the page
 * inside it focused: it goes back to the saved tab's editor, as a tab switch hands it over
 * (docs/spec/shell.md, Focus). A focus anywhere else stays.
 */
function returnFocus(tab: Tab): void {
  const focused = document.activeElement
  if (tab.closed || workspace.active !== tab.id) return
  if (
    focused &&
    focused !== document.body &&
    !(focused === tab.frame && frameFocusOnBody(tab.frame))
  )
    return
  tab.send({ type: 'focus' })
}

/** Whether the page inside an editor's frame has its focus on nothing but its body. */
function frameFocusOnBody(frame: HTMLIFrameElement): boolean {
  const inner = frame.contentDocument
  return !!inner && (!inner.activeElement || inner.activeElement === inner.body)
}

/**
 * The tab's content in a Save As format, written nowhere (a conversion, or bytes for an
 * outside AI tool): the tab's file and saved state stay as they are.
 */
export async function captureTab(tab: Tab, format?: string, agent = false): Promise<EditorCapture> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning)
    throw new Error(t('editorNotReady'))
  await tab.recovery.pause()
  try {
    return (await serialize(tab, false, format, agent, undefined, true)).file
  } finally {
    tab.recovery.resume()
  }
}
