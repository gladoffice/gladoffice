// SPDX-License-Identifier: Apache-2.0
// Captures, recovery copies, exports and saving a tab.
import { BackgroundCaptureDeferred } from '../../capture-state'
import {
  type EditorCapture,
  type EditorKind,
  type ExportMethod,
  type OfficeFile,
  PlatformCancelledError,
  PlatformError,
  type SaveFormat,
  type SaveOptions,
  SavePersistenceError,
  type SaveResult,
  isChangedOnDisk,
  isPlatformCancellation,
  isSaveRefused,
  platform,
} from '@gladoffice/platform'
import { Tab, findTab, linkedTabs, requests, scheduleSession, workspace } from './state.svelte'
import type {
  FontEmbedSetting,
  FontEmbedState,
  ReplacedFont,
} from '@gladoffice/platform/font-embed'
import { storedMimetype } from '@gladoffice/platform/zip-head'
import { hasSignature } from '@gladoffice/ooxml-repair/has-signature'
import {
  type SaveFontsChoice,
  askChangedOnDisk,
  askConfirm,
  askGesture,
  askSaveFormat,
  askSaveGesture,
} from '../dialogs.svelte'
import {
  currentSaveFormat,
  fontEmbedStateFrom,
  needsFreshSaveGesture,
  needsSaveFormatChoice,
} from '../../save-intent'
import { firstSaveStem } from '@gladoffice/platform/file-stem'
import { fileNameFor } from '../../doc-name'
import { scheduleIdle, whenInputRests } from '../../idle'
import { isViewer, tileKind } from '../../file-kind'
import { messageForError } from '../error-message'
import { isInputError } from '@gladoffice/platform/error-report'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { notify } from '../notices.svelte'
import { contentDigest } from './editor'
import { notifyNotKept, refreshRecent } from './recent'
import { reopenTab } from './tabs'
import { t } from '../../i18n/runtime.svelte'

/** A capture fails after 120 s without an answer or a progress report from the editor. */
export function armCaptureTimeout(requestId: string): void {
  const request = requests.get(requestId)
  if (!request) return
  clearTimeout(request.timer)
  request.timer = window.setTimeout(() => {
    requests.delete(requestId)
    // its late answer is dropped here and by the host, which keeps none of it
    findTab(request.tabId)?.send({ type: 'capture-dropped', requestId })
    request.reject(new Error(t('editorTimeout')))
  }, 120_000)
}

/**
 * A capture this shell took, by its bytes: the request it answered (the editor's host keeps a
 * Save's bytes, so `saved` names the capture instead of sending them back: docs/spec/quality.md,
 * Saves and opens off the page) and the revision it holds (docs/spec/shell.md, Save state).
 */
const captures = new WeakMap<Uint8Array, { id: string; rev: number }>()

/** The revision a capture this shell took holds. */
export const captureRev = (file: OfficeFile): number | undefined => captures.get(file.bytes)?.rev

/**
 * The `saved` message for `written`, the file made from the capture `captured`: it names that
 * capture and its revision when this shell took it, so the editor marks saved exactly that step
 * (an outside agent's `document_mark_saved`, a linked tab's save); otherwise the bytes go along,
 * and an editor that did not capture them marks nothing saved (docs/spec/image-editor.md, Busy).
 */
export function savedMessage(captured: OfficeFile, written: OfficeFile, clean: boolean) {
  const capture = captures.get(captured.bytes)
  const { bytes: _bytes, ...meta } = written
  return capture
    ? ({ type: 'saved', file: meta, capture: capture.id, rev: capture.rev, clean } as const)
    : ({ type: 'saved', file: written, clean } as const)
}

/** The tab's own file holds the revision `rev` now (never back to an older one). */
export function markSaved(tab: Tab, rev: number | undefined): void {
  tab.savedRev = Math.max(tab.savedRev, rev ?? tab.editRev)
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
  /** `format` is the tab's own, for a plain Save */
  ownFormat = false,
): Promise<OfficeFile> {
  if (!tab.mounted || !tab.channel || tab.closed)
    return Promise.reject(new Error(t('editorNotReady')))
  const requestId = crypto.randomUUID()
  // a legacy editor's capture holds at least what it reported before it was asked
  const asked = tab.editRev
  return new Promise<OfficeFile>((resolve, reject) => {
    const resolved = ({ rev, ...file }: EditorCapture) => {
      // a recovery capture that answers with the very bytes of a capture the host keeps (an
      // unchanged SVG) never takes that capture's id: the host keeps only the other one
      if (ArrayBuffer.isView(file.bytes) && !(background && captures.has(file.bytes)))
        captures.set(file.bytes, { id: requestId, rev: typeof rev === 'number' ? rev : asked })
      resolve(file)
    }
    requests.set(requestId, { tabId: tab.id, resolve: resolved, reject, timer: 0, background })
    armCaptureTimeout(requestId)
    tab.send({
      type: 'serialize',
      requestId,
      background,
      ...(format ? { format } : {}),
      ...(agent ? { agent } : {}),
      ...(fonts ? { fonts } : {}),
      ...(copy ? { copy } : {}),
      ...(ownFormat ? { ownFormat } : {}),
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

/**
 * The tab's fonts that writing `format` draws in another face (docs/spec/font-embedding.md,
 * 10): none for a format that keeps font names, when the editor gives no font list, or when
 * the check fails, which never blocks a save. `read`: the list, perhaps already asked for.
 */
export async function replacedFontsOf(
  tab: Tab,
  format: string | undefined,
  read: () => Promise<FontEmbedState | undefined> = () => askFontEmbedding(tab),
): Promise<ReplacedFont[]> {
  try {
    const { drawsText, replacedFonts } = await import('@gladoffice/fonts/substitution')
    if (!drawsText(format)) return []
    const rows = (await read())?.rows ?? []
    // Docs and Sheets PDFs write real text and need the font's bytes; the artboard editors
    // draw a font they cannot read into the page picture instead (fonts.md, Exports)
    const unreadable = format === 'pdf' && (tab.kind === 'docs' || tab.kind === 'sheets')
    return replacedFonts(rows, { unreadable })
  } catch {
    return []
  }
}

/**
 * Whether the save goes on: true at once when every font is available here, else the
 * user's answer to the list of fonts that will be replaced.
 */
async function confirmReplacedFonts(replaced: ReplacedFont[]): Promise<boolean> {
  if (!replaced.length) return true
  // the list was just worked out with this module, so it is loaded already
  const { replacedFontsList } = await import('@gladoffice/fonts/substitution').catch(() => ({
    replacedFontsList: undefined,
  }))
  if (!replacedFontsList) return true
  return askConfirm({
    title: t('saveAs'),
    message: t('fontsReplacedAsk', {
      fonts: replacedFontsList(replaced, t('fontNoticeSimilarFont')),
    }),
    confirm: t('fontsReplacedContinue'),
  })
}

/** An editor's answer to `font-embedding`, checked: only the asking tab's counts. */
export function fontEmbeddingAnswer(tab: Tab, requestId: string, state: unknown): void {
  const request = fontRequests.get(requestId)
  if (request?.tabId === tab.id) request.done(fontEmbedStateFrom(state))
}

const isNamed = (file: OfficeFile, ext: string) => file.name.toLowerCase().endsWith(ext)

/**
 * Whether the recovery copy lacks what the tab's own file holds, so a plain Save would write
 * less over it: a sound's WAV without the tags its MP3, FLAC or Opus has, a layered picture's
 * `.gladimage` without its photo's EXIF and save options, or the workbook of a JSON,
 * CSV or TSV file, which no longer knows the file's own values, nor the rows that did not fit a
 * sheet (docs/spec/shell.md, Restore).
 */
const lacksOwn = (own: OfficeFile, copy: OfficeFile): boolean =>
  (isNamed(copy, '.wav') && !isNamed(own, '.wav') && !copy.keepsTags) ||
  (isNamed(copy, '.gladimage') && !isNamed(own, '.gladimage')) ||
  ['.json', '.csv', '.tsv'].some((ext) => isNamed(own, ext) && !isNamed(copy, ext))

/**
 * Counts which file on disk the tab's edits are made on, ahead of its recovery copies: a hidden
 * page's copy is written at once, so it waits for nothing.
 */
export async function noteBase(tab: Tab): Promise<void> {
  const { file, base: source } = tab
  tab.baseDigest = undefined
  const base = await (source ?? file?.bytes)
  // not counted: the copy is held to the stored one, as an older app's is
  const digest = base ? await contentDigest(base).catch(() => undefined) : 'unknown'
  // a count begun for an earlier base may end last
  if (file && tab.file === file && tab.base === source) tab.baseDigest = digest
}

/**
 * The tab shows its recovery copy: that copy is its last one, so it is captured again only
 * after an edit (docs/spec/quality.md, Recovery copies).
 */
export function restoredFrom(tab: Tab, recovery: OfficeFile): void {
  tab.recoveryFile = recovery
  tab.copiedRev = tab.editRev
  // its edits were made on another file than the tab's: a Save asks first
  const own = tab.file?.bytes
  if (own && recovery.base) {
    tab.base = contentDigest(own).then(
      (digest) => (digest === recovery.base ? own : null),
      () => null,
    )
    // its next copies are of edits on that same file
    tab.baseDigest = recovery.base
  }
  // a picture's or 3D model's copy from before copies had a `base` does not say that its file
  // held parts a save leaves out
  const unsaid = !recovery.base && (tab.kind === 'image' || tab.kind === 'scene3d')
  if (recovery.saveAsFirst || (tab.file && (unsaid || lacksOwn(tab.file, recovery))))
    tab.saveAsFirst = true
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
export const unsavedEdit = (tab: Tab): boolean => tab.dirty && tab.editRev !== tab.copiedRev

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
    const captured = await serialize(tab, true)
    if (tab.closed) return
    // a tab that never saves over its file unasked stays so when restored from this copy
    const file = {
      ...captured,
      ...(tab.saveAsFirst ? { saveAsFirst: true as const } : {}),
      ...(tab.baseDigest ? { base: tab.baseDigest } : {}),
    }
    await platform.autosave.put(file)
    // a separate record: never the tab's own file (docs/spec/shell.md, Save state)
    tab.recoveryFile = file
    tab.copiedRev = captureRev(file) ?? tab.editRev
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

// the desktop app's dialogs are the main process's, which take no click of the page's, though
// its Chromium has showSaveFilePicker too (shell.md, One more click, made plain)
const browserPicker = () =>
  platform.app !== 'desktop' &&
  typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'

function saveWithUserGesture(
  file: OfficeFile,
  options: SaveOptions,
  signal?: AbortSignal,
  kind?: string,
): Promise<OfficeFile> {
  if (!needsFreshSaveGesture(browserPicker(), navigator.userActivation))
    return platform.files.save(file, options)
  // the "ready to save" prompt waits for the user, as the picker does
  options.onPick?.()
  return askSaveGesture(file, options, signal, kind)
}

function exportWithUserGesture(file: OfficeFile, signal?: AbortSignal): Promise<ExportMethod> {
  if (!needsFreshSaveGesture(browserPicker(), navigator.userActivation))
    return platform.files.export(file)
  return askGesture(file.name, () => platform.files.export(file), signal)
}

/**
 * An editor's export, written by the shell (docs/spec/shell.md, Exports): true when
 * written, false when the user closed the dialog; never a save or a recent file.
 * `signal` closes the "ready to save" prompt (an AI export the user stopped).
 */
export async function exportFromEditor(
  { notices = [], ...file }: OfficeFile & { notices?: string[] },
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    const method = await exportWithUserGesture(file, signal)
    notify(
      method === 'picker-failed'
        ? t('pickerFailedDownload', { name: file.name })
        : method === 'download'
          ? t('downloadStartedFor', { name: file.name })
          : t('savedName', { name: file.name }),
    )
    for (const notice of notices) notify(notice)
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
    tab.send({
      type: 'exported',
      requestId,
      outcome: 'failed',
      message: messageForError(error),
      ...(isInputError(error) ? { input: true as const } : {}),
    })
  }
}

/**
 * Remove the recovery copy this tab wrote or opened, only while it is still that copy:
 * another window may have replaced it with newer work. A failure is reported, never thrown.
 */
export async function removeOwnRecovery(tab: Tab): Promise<void> {
  const own = tab.recoveryFile
  // a copy holding an edit the saved file lacks stays (docs/spec/shell.md, Save state)
  if (!own || tab.copiedRev > tab.savedRev) return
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
function keepVersion(
  tab: Tab,
  saved: OfficeFile,
  replaced?: Promise<OfficeFile | undefined>,
  from?: string,
) {
  const write = import('../../versions/store')
    .then(({ versionStore }) => versionStore().record(saved, replaced, from))
    .then(() => {
      tab.versionKept = saved.id
      const read = tab.firstReplaced?.fileId
      if (read === saved.id || (read && read === from)) tab.firstReplaced = undefined
    })
    .catch((error: unknown) => {
      if (error instanceof PlatformError && error.code === 'storage-unavailable') return
      notify(
        () => t('versionKeepFailed', { name: saved.name, error: messageForError(error) }),
        true,
      )
    })
  versionWrites.add(write)
  void write.then(() => versionWrites.delete(write))
}

/** versions a save is still keeping: a save is done (and its tab clean) before them */
const versionWrites = new Set<Promise<void>>()

/** A save under way, from its write until its version is queued (or none is kept). */
function holdLocalVersions(): () => void {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  versionWrites.add(held)
  return () => {
    versionWrites.delete(held)
    release()
  }
}

/** The versions saves are still keeping, kept: what closing the desktop window waits for. */
export async function localVersionsSettled(): Promise<void> {
  while (versionWrites.size) await Promise.all([...versionWrites])
}

/** kinds that adopt a file in another format in place, never reopening (shell.md, Save state) */
const KEEPS_DOCUMENT = new Set<EditorKind>(['image', 'audio', 'music'])

/**
 * A save in `format` writes a copy and leaves the tab as it is (docs/spec/shell.md, Save
 * state): a viewer's, an export format's, another format's while the tab has its own file
 * (the editor's own project excepted: owner decision, 2026-12-02), and in a git folder the
 * same package's other form, which makes no version (git-folder.md, Opening).
 */
function isCopy(
  tab: Tab,
  format: SaveFormat | undefined,
  current: SaveFormat | undefined,
  inGitFolder: boolean,
): boolean {
  if (isViewer(tab.kind) || format?.export) return true
  if (!format || !current || format.id === current.id) return false
  const otherForm =
    !!format.folder !== !!current.folder && format.extensions[0] === current.extensions[0]
  return otherForm ? inGitFolder : !!tab.file && !format.project
}

/** A Save As of the tab in `formatId` reopens it on the written file (shell.md, Save as type). */
export async function saveAsReopens(tab: Tab, formatId: string): Promise<boolean> {
  const format = tab.saveFormats?.find((entry) => entry.id === formatId)
  const current = currentTabFormat(tab)
  if (!format || !current || format.id === current.id || KEEPS_DOCUMENT.has(tab.kind)) return false
  const git = platform.gitFolder ? await import('../../git-folder/shell') : undefined
  const here = tab.file ? await git?.planGitSave(tab) : undefined
  return !isCopy(tab, format, current, !!here)
}

function notifyUnrecorded(error: SavePersistenceError): void {
  const key = error.result.method === 'download' ? 'downloadedButNoRecovery' : 'savedButNoRecovery'
  notify(() => t(key, { error: messageForError(error) }), true)
}

/**
 * The format the tab's file is by its bytes: a package whose stored `mimetype` is a format's,
 * whatever its name (an Audio project named `Interview.wav`, a project folder named
 * `Interview`), so a name never makes a project count as a flat sound (docs/spec/shell.md,
 * Save as type).
 */
function formatByContent(formats: SaveFormat[], file: OfficeFile | undefined) {
  const mimetype = file?.bytes && storedMimetype(file.bytes)
  if (!mimetype) return undefined
  const matching = formats.filter((format) => format.mimeType === mimetype)
  return matching.find((format) => !!format.folder === (file.form === 'folder')) ?? matching[0]
}

/** The tab's Save As format now: its file's, else the editor's first (default) one. */
export function currentTabFormat(tab: Tab): SaveFormat | undefined {
  // what the file's bytes are comes before any name; an unsaved document is in the editor's
  // first (default) format; an editor that opened its file as a copy in another format
  // (Sheets' .xlsx of an .xls) names it; a seeded tab's is its seed's (a duplicated project)
  const file = tab.file ?? tab.seed
  return (
    tab.saveFormats &&
    (formatByContent(tab.saveFormats, file) ??
      currentSaveFormat(tab.saveFormats, tab.title, file?.form) ??
      currentSaveFormat(tab.saveFormats, file?.name, file?.form) ??
      tab.saveFormats[0])
  )
}

/** The user's Save or Save As: kept for when the editor has mounted while it still loads. */
export function requestSave(tab: Tab, saveAs = false, options?: { preselect?: string }): void {
  if (tab.mounted) void saveTab(tab, saveAs, options)
  else if (!tab.failure) tab.saveOnMount = saveAs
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
    /** why a save failed, for a caller that answers an AI */
    onError?: (error: unknown) => void
  } = {},
): Promise<boolean> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning) return false
  // the file is edited in another window: Edit here first (shell.md, Same file in several windows)
  if (tab.openElsewhere) {
    notify(() => t('openElsewhereSaveBlocked', { name: tab.title }), true)
    return false
  }
  // an earlier Save As's copy is not what this save wrote, a linked save's included
  tab.savedCopy = undefined
  // a linked tab's Save writes back into its host (docs/spec/shell.md, Linked tabs)
  // (never a newer GladOffice's file, which asks where first: editor.ts, keepNewerFile)
  if (tab.link && !saveAs && !tab.saveAsFirst) return (await linkedTabs()).saveLinked(tab)
  // a viewer's Save is Save As: it only converts (docs/spec/viewers.md, The viewer frame)
  const viewer = isViewer(tab.kind)
  if (viewer) saveAs = true
  // a viewer with no format to convert to (the hex viewer) has nothing to save
  if (viewer && !tab.saveFormats?.length) return false
  // what this save replaces, read before it is written (docs/spec/version-history.md)
  const failedFirst = tab.firstReplaced
  let replaced = viewer ? undefined : replacedCopy(tab)
  // the user chooses (no ring) or the shell works (the ring); either blocks another save
  const choosing = (open: boolean) => {
    tab.saveOpen = open
    tab.saving = !open
    // the keys reach the document while the save runs in the background (shell.md, Focus)
    if (!open) returnFocus(tab)
  }
  choosing(true)
  let reopen: OfficeFile | undefined
  let releaseVersions: (() => void) | undefined
  try {
    // Save As › Save as type: chosen before the editor serializes (docs/spec/shell.md)
    const current = currentTabFormat(tab)
    // the Embed fonts row of a format that embeds fonts (docs/spec/font-embedding.md, 2);
    // unchanged, or for an AI's save, the stored setting holds
    let fonts: FontEmbedSetting | undefined
    // read once: the Embed fonts row and the replaced-fonts question share it
    let fontState: Promise<FontEmbedState | undefined> | undefined
    const readFonts = () => (fontState ??= askFontEmbedding(tab))
    const preselected = tab.saveFormats?.find((entry) => entry.id === options.preselect) ?? current
    const fontsChoice: SaveFontsChoice | undefined =
      !options.agent && tab.saveFormats?.some((entry) => entry.fonts)
        ? { state: readFonts, choose: (setting) => (fonts = setting) }
        : undefined
    // a first Save whose own type loses the macros says so, as Save As does (conversions.md, 11)
    // and an edited signed file that its signature ends (A signed file): the file on disk, as a
    // reopened tab's own bytes may have lost it (Inspect document, Restore)
    const base = await (tab.base ?? tab.file?.bytes)
    const onDisk = base ?? tab.file?.bytes
    const signed = !viewer && !!onDisk && (tab.signedInside || hasSignature(onDisk))
    const ends = signed && tab.dirty
    const warns = !options.agent && (ends || (tab.saveAsFirst && !!current?.macros))
    const format = options.format
      ? tab.saveFormats?.find((entry) => entry.id === options.format)
      : viewer || needsSaveFormatChoice(saveAs || warns, tab.saveFormats, options.agent)
        ? await askSaveFormat(
            tab.title,
            ends
              ? tab.saveFormats!.map((entry) => ({ ...entry, signed: true as const }))
              : tab.saveFormats!,
            preselected,
            tab.kind,
            fontsChoice,
            tileKind(tab.kind, tab.docKind),
          )
        : undefined
    // the user's Save As names the fonts drawn here in another face before anything is
    // written (docs/spec/font-embedding.md, 10); the workspace control's `format` never asks.
    // The PDF editor's plain Save asks too, as it is how a PDF is usually written, but once
    // per set of fonts in the session.
    const plainAsks = !saveAs && tab.kind === 'pdf'
    if ((saveAs || plainAsks) && !viewer && !options.agent && !options.format) {
      const fallen = await replacedFontsOf(tab, (format ?? current)?.id, readFonts)
      const key = fallen.map((font) => font.family).join('\n')
      if (!plainAsks || key !== tab.fontsAgreed) {
        if (!(await confirmReplacedFonts(fallen))) return false
        if (plainAsks) tab.fontsAgreed = key
      }
    }
    // a save in a git folder is a version there, maybe with a note (git-folder.md); a plain
    // Save plans it now, any save commits where it went
    const git = !viewer && platform.gitFolder ? await import('../../git-folder/shell') : undefined
    // the tab's file in a git folder, looked up afresh (never a cached mark)
    const here = tab.file ? await git?.planGitSave(tab) : undefined
    const plan = !saveAs && !format ? here : undefined
    // an AI edit's version is made only in a git folder: never an AI save outside one, nor a
    // question where to save, which waits for the user's own Save
    if (options.message !== undefined && (!plan || tab.saveAsFirst || ends)) return false
    // a version Restore reopened replaces the file on disk only when the user agrees, also
    // when the folder stopped keeping history since
    const restored = git && !saveAs && !format ? await git.askRestoredSave(tab) : undefined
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
    // the target is decided before the editor is asked (docs/spec/shell.md, Save state)
    const decided = isCopy(tab, format, current, !!here)
    // a restored tab's editor opened its recovery copy, which may be in another format
    // (Sheets keeps a CSV's as a workbook): a plain Save names the tab's own (Restore), also in
    // a tab that only wrote such a copy, so the editor is told that nobody chose it
    const recovered =
      tab.recoveryFile &&
      tab.saveFormats &&
      currentSaveFormat(tab.saveFormats, tab.recoveryFile.name)
    const own =
      !format && tab.file && recovered && recovered.id !== current?.id ? current : undefined
    // the outside agent's edits this capture holds; one noted later is its own version
    const outsideSeen = git?.outsideEditsSeen()
    // what a Save As in another format changed, in the user's language; not file data
    const {
      notices = [],
      saveAsFormat,
      firstTitle,
      infoDropped,
      // a file the user saved is checked, whatever recovery copy the editor opened
      saveAsFirst: _checked,
      ...file
    } = (await serialize(
      tab,
      false,
      (format ?? own)?.id,
      options.agent,
      fonts,
      decided,
      !!own,
    )) as EditorCapture
    // the Info fields this save left out, for a live caller (control-host.svelte.ts)
    tab.infoDropped = infoDropped
    // A loss warning inside the editor can choose another advertised format, as a type choice.
    const target = saveAsFormat
      ? tab.saveFormats?.find((entry) => entry.id === saveAsFormat)
      : format
    const changedFormat = target && current && target.id !== current.id
    // the loss warning's choice is the last word on the type, so on copy or not
    const copy = saveAsFormat ? isCopy(tab, target, current, !!here) : decided
    // the tab reopens on a file in another format (or another form)
    const reopens = !copy && changedFormat && !KEEPS_DOCUMENT.has(tab.kind)
    // a copy, and a file the tab reopens on, is stored under its own id, never over the tab's
    // file: an adopt left for an edit keeps both reachable from Recent (docs/spec/shell.md)
    // a signed file with no edit in this capture keeps its own bytes: Slides writes it anew
    // (but not under another type's name: an .ods is an .xlsx while the converter is not there)
    const typeOf = (name = '') => name.split('.').pop()!.toLowerCase()
    const untouched =
      signed &&
      !changedFormat &&
      typeOf(file.name) === typeOf(tab.file?.name) &&
      (captureRev(file) ?? tab.editRev) <= tab.savedRev
    const written = {
      ...file,
      ...(copy || reopens ? { id: crypto.randomUUID() } : {}),
      ...(untouched ? { bytes: tab.file!.bytes } : {}),
    }
    // a package folder's entries as its writer left them: this save's version holds them
    let entries: ReadonlyMap<string, Uint8Array> | undefined
    // closing the window waits from the write until this save's version is queued: the tab
    // is clean before its version starts
    const releaseGit = git?.holdVersions()
    const releaseLocal = holdLocalVersions()
    releaseVersions = () => {
      releaseGit?.()
      releaseLocal()
    }
    // written to disk though its record was not stored: the write decides the tab's file
    let unrecorded: SavePersistenceError | undefined
    let asksWhere =
      saveAs ||
      (!tab.file && !!tab.seed) ||
      tab.saveAsFirst ||
      !!changedFormat ||
      (signed && !untouched)
    const toWrite =
      // a tab the user named saves under its name (docs/spec/shell.md, Tabs › Names); one
      // still on its default name suggests its first page's title (First save suggests…)
      tab.renamed
        ? { ...written, name: fileNameFor(tab.title, file.name, tab.named) }
        : firstTitle !== undefined && !tab.named && !tab.fromFile
          ? {
              ...written,
              name: fileNameFor(firstSaveStem(firstTitle) || tab.title, file.name, false),
            }
          : written
    const write = (replace?: true) =>
      saveWithUserGesture(
        toWrite,
        {
          saveAs: asksWhere,
          ...(base === undefined ? {} : { base }),
          ...(replace ? { replace } : {}),
          ...(target ? { extensions: target.extensions } : {}),
          // a package written as a folder (docs/spec/gladdoc.md, Folder form)
          ...(target?.folder
            ? {
                folder: true,
                // the picked folder holds a package of that name: asked, as a file picker asks
                replaceFolder: (name: string) =>
                  askConfirm({
                    message: t('replaceFolderConfirm', { name }),
                    confirm: t('replaceFolder'),
                  }),
              }
            : {}),
          ...(git && !copy ? { onEntries: (written) => (entries = written) } : {}),
          // a copy's dialog starts beside the tab's own file (docs/spec/desktop.md)
          ...(copy ? { startFrom: tab.file?.id ?? file.id } : {}),
          onPick: () => choosing(true),
          onWrite: () => choosing(false),
        },
        options.signal,
        tileKind(tab.kind, tab.docKind),
      )
    const saved = await write()
      .catch(async (error: unknown) => {
        // changed by another program since: the person decides (shell.md, A file changed on
        // disk); an AI is told
        if (!isChangedOnDisk(error) || options.agent) throw error
        choosing(true)
        const answer = await askChangedOnDisk(tab.title)
        if (!answer) throw new PlatformCancelledError('Save file')
        if (answer === 'save-as') {
          asksWhere = true
          return write()
        }
        // the version history keeps what is replaced, read before the save writes
        const onDisk = await platform.files.get(toWrite.id, { disk: true }).catch(() => undefined)
        replaced = Promise.resolve(onDisk)
        return write(true)
      })
      .catch((error: unknown) => {
        if (!(error instanceof SavePersistenceError)) throw error
        unrecorded = error
        return error.result.file
      })
    const result = platform.files.lastSaveResult(saved.id) ?? unrecorded?.result
    if (unrecorded) notifyUnrecorded(unrecorded)
    else notify(savedNotice(result, saved.name))
    for (const notice of notices) notify(notice)
    const rev = captureRev(file)
    // an adopt that would reopen the tab on a file without an edit made while it was written
    // leaves the tab as it was: still unsaved, on its own file
    // a host whose linked tabs are unsaved asks before it reopens; Cancel leaves it as it was
    // (shell.md, Linked tabs)
    const unsavedLinks = reopens
      ? workspace.tabs.filter((other) => other.link?.hostId === tab.id && other.dirty)
      : []
    const stays =
      unsavedLinks.length > 0 && !(await (await linkedTabs()).confirmCloseHost(tab, unsavedLinks))
    if (copy || stays || (reopens && tab.editRev !== rev)) {
      // the converted file is written, and the tab stays on its own file (a viewer's; an export
      // format's, such as an icon too small to hold the picture: docs/spec/image-editor.md, ICO
      // out; another format's while the tab has a file)
      tab.savedCopy = { name: saved.name, ...(result?.method ? { method: result.method } : {}) }
      // no `saved` will name this capture, so its host lets the bytes go now
      const kept = captures.get(file.bytes)
      if (kept) tab.send({ type: 'capture-dropped', requestId: kept.id })
      // it records no version, so this save's read of the tab's file is not kept
      if (!failedFirst) tab.firstReplaced = undefined
      void refreshRecent()
      return true
    }
    // an unrecorded destination's id has no stored handle naming it (the source's, or none),
    // so after a reload a plain Save could not write it: the next Save asks where again
    tab.saveAsFirst = !!unrecorded && asksWhere
    // the versions of the file the tab leaves follow it to the file it reopens on
    const from = reopens ? tab.file?.id : undefined
    tab.seed = undefined
    // the editor's own project is the tab's file now: a linked tab's next Save writes it, never
    // the project's ZIP into the host as the linked part (shell.md, Linked tabs)
    if (target?.project) tab.link = undefined
    // a version Restore reopened is written: later saves are ordinary ones
    tab.restoredFrom = undefined
    markSaved(tab, rev)
    // its recovery copy may not come back over the saved file, unless it holds a later edit
    await removeOwnRecovery(tab)
    // a file adopted in another format: the editor reopens on it in its place
    if (reopens) reopen = saved
    // a save that asked where (Save As, or a Save the picker had to place) may have left the
    // opened file: a later pick of that file must not find this tab by its fingerprint
    // (shell.md, Recovery: opening a file a tab shows)
    if (asksWhere || result?.picked) tab.openedAs = undefined
    tab.file = saved
    tab.base = undefined
    if (!untouched) tab.signedInside = false
    void noteBase(tab)
    tab.title = saved.name
    tab.named = true
    // the app saved it somewhere of its own: the outside tool's path is not this file's now
    tab.agentPath = undefined
    tab.saveMethod = result?.method
    // the saved file holds the capture's bytes, which its editor still has
    tab.send(savedMessage(file, saved, !tab.dirty))
    // in a git folder the version is a commit, not a copy on this device (git-folder.md):
    // the folder of where the save went, a Save As's destination included
    const landed = git ? await git.planGitSave(tab) : undefined
    // an outside agent's pending edits are in this version now
    git?.savedOutsideEdits(tab, outsideSeen)
    if (git && landed) {
      const message = options.message ?? restored
      // closing waits for the local version a document git ignores keeps instead
      const release = holdLocalVersions()
      void git
        .commitTabSave(tab, landed, saved, {
          ...(entries ? { entries } : {}),
          ...(message !== undefined ? { message } : {}),
          ...(note ? { note } : {}),
          keepLocal: () => keepVersion(tab, saved, replaced, from),
        })
        .finally(release)
    } else keepVersion(tab, saved, replaced, from)
    scheduleSession()
    void refreshRecent()
    return true
  } catch (error) {
    options.onError?.(error)
    if (!isPlatformCancellation(error))
      notify(
        () => t('saveFailed', { name: tab.title, error: messageForError(error) }),
        error,
        // the file stays as it was; a copy elsewhere may still be written (spreadsheet.md,
        // A refused workbook is never saved in place)
        isSaveRefused(error) && !saveAs
          ? { label: () => t('saveAs'), run: () => void saveTab(tab, true) }
          : undefined,
      )
    return false
  } finally {
    releaseVersions?.()
    tab.saveOpen = false
    tab.saving = false
    tab.recovery.resume()
    if (tab.dirty && !tab.closed) void autosave(tab)
    if (reopen) void reopenTab(tab, tab.kind, reopen, true, { linkedAsked: true })
    else returnFocus(tab)
  }
}

/**
 * The shell's dialogs and the file picker can leave the focus on the page's body (Docs and
 * Sheets after Save As), on a control of the closed dialog, or, in Firefox, on the editor's
 * frame with the body of the page inside it focused: it goes back to the saved tab's editor,
 * as a tab switch hands it over (docs/spec/shell.md, Focus). A focus anywhere else stays.
 */
export function returnFocus(tab: Tab): void {
  const focused = document.activeElement
  if (tab.closed || workspace.active !== tab.id) return
  if (
    focused &&
    focused !== document.body &&
    !focused.closest('dialog:not([open])') &&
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
    return (await serialize(tab, false, format, agent, undefined, true)) as EditorCapture
  } finally {
    tab.recovery.resume()
  }
}

/**
 * A save an outside AI tool made (docs/spec/agent-rpc.md, Workspace control): it took the
 * tab's content when the tab's revision was `revision` and wrote `file` where it chose. The
 * tab takes the file as its saved state, as a recent file with no file handle (the browser
 * cannot write that place, so the next Save in the app asks where), and is clean unless it
 * was edited since.
 */
export async function markTabSaved(tab: Tab, file: OfficeFile, revision: number): Promise<void> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning)
    throw new Error(t('editorNotReady'))
  tab.saving = true
  try {
    await tab.recovery.pause()
    const stored = await platform.files.fromFile(
      new File([file.bytes as Uint8Array<ArrayBuffer>], file.name, { type: file.mimeType }),
    )
    // the tab's file is this one now, which holds exactly that revision, even an older one
    tab.savedRev = captureRev(file) ?? revision
    await removeOwnRecovery(tab)
    const previous = tab.outsideFileId
    tab.outsideFileId = stored.id
    tab.openedAs = undefined
    tab.file = stored
    tab.base = undefined
    void noteBase(tab)
    tab.seed = undefined
    tab.title = stored.name
    tab.named = true
    tab.saveMethod = 'file-system'
    // the capture the tool wrote, named: the editor marks saved only what it captured
    tab.send(savedMessage(file, stored, !tab.dirty))
    notify(t('savedName', { name: stored.name }))
    notifyNotKept(stored.id)
    if (previous && previous !== stored.id) void platform.files.forget([previous])
    scheduleSession()
    void refreshRecent()
  } finally {
    tab.saving = false
    tab.recovery.resume()
    if (tab.dirty && !tab.closed) void autosave(tab)
  }
}
