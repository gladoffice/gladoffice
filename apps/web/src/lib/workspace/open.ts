// SPDX-License-Identifier: Apache-2.0
// Opening files: picked, dropped or recent, with their recovery copies.
import type { CompositionNote } from '../../hyperframes'
import { FEATURE_VIDEO } from '@gladoffice/platform/features'
import {
  type EditorKind,
  type OfficeFile,
  isPlatformCancellation,
  platform,
  sameFileContent,
} from '@gladoffice/platform'
import { Tab, activate, restoredTab, workspace } from './state.svelte'
import {
  editorChoiceFor,
  editors,
  fileKind,
  supportedExtensions,
  isTemplate,
} from '../../file-kind'
import { contentDigest } from './editor'
import { removeCopies } from './save'
import { createTab, openFileWith, reopenTab, replaceTab } from './tabs'
import { historyStep } from '../history-queue'
import { settingsClosed, ui } from '../ui.svelte'
import { hasRecoveryChanges } from '../../recovery'
import { messageForError } from '../error-message'
import { dismiss, notify } from '../notices.svelte'
import { askConfirmAnswer } from '../dialogs.svelte'
import { notifyNotKept, refreshRecent } from './recent'
import { routeFile } from '../../route-file'
import { cloudHere } from '../../cloud/here'
import { t } from '../../i18n/runtime.svelte'

/**
 * The tab already showing this file: the same platform id, or (without file handles a
 * second pick gets a new id) the same name, time, size and content as the file it opened.
 * Name, time and size alone never prove two files are one, and a file read through its own
 * handle is known by its id: an identical copy elsewhere is another file to save to.
 */
async function findOpenTab(file: OfficeFile): Promise<Tab | undefined> {
  const byId = workspace.tabs.find((tab) => tab.file?.id === file.id)
  if (byId || platform.files.diskReader?.(file.id)) return byId
  if (cloudHere && (await platform.files.recall?.(file.id))) return undefined
  const alike = workspace.tabs.filter(
    (tab) =>
      tab.openedAs?.name === file.name &&
      tab.openedAs.lastModified === file.lastModified &&
      tab.openedAs.size === file.bytes.byteLength,
  )
  if (!alike.length) return undefined
  const digest = await contentDigest(file.bytes)
  for (const tab of alike) if ((await tab.openedAs!.digest) === digest) return tab
  return undefined
}

/**
 * The open tab's file as another program left it since the tab read or wrote it, when `file`,
 * just read, says so (docs/spec/shell.md, A file changed on disk). Only a file with a handle: a
 * stored copy may be older than the tab's own.
 */
async function changedUnder(tab: Tab, file: OfficeFile): Promise<OfficeFile | undefined> {
  const own = tab.file
  if (own?.id !== file.id || tab.saveRunning || !(await platform.files.recall?.(file.id))) return
  const bytes = await tab.base?.bytes
  const same = (now: OfficeFile) => !!bytes && sameFileContent(now, { ...own, bytes })
  if (await same(file)) return
  // read again: a save may have ended since
  const now = (await platform.files.get(file.id, { disk: true, quick: true })) ?? file
  return (await same(now)) || tab.saveRunning || tab.file !== own ? undefined : now
}

/** Say that a file could not be read and its stored copy opened (shell.md, A file changed on disk),
 * or that the last save into its folder was cut off (gladdoc.md). */
function notifyStoredCopy(file: OfficeFile): void {
  const key = platform.files.isUnreadCopy?.(file)
    ? 'openedStoredCopy'
    : platform.files.isCutOff?.(file) && 'openedCutOffSave'
  if (key) notify(() => t(key, { names: file.name }), false, [], { stay: true })
}

/** what a composition's import left out, in a notice (docs/spec/video.md, 5, Import) */
/** the name a composition had, by the id of the video file it opened as (its notice names it) */
export const compositionNames = new Map<string, string>()

export function notifyComposition(name: string, notes: CompositionNote[]): void {
  const text = (n: CompositionNote): string =>
    n.kind === 'script'
      ? t(n.gsap ? 'compositionScriptedMotion' : 'compositionScripts')
      : n.kind === 'lottie'
        ? t('compositionLottie', { name: n.name })
        : n.kind === 'canvas'
          ? t('compositionCanvas', { name: n.name })
          : n.kind === 'remote'
            ? t('compositionRemote', { count: String(n.count) })
            : n.kind === 'cut'
              ? t('compositionRepeats', { name: n.name })
              : `${n.name}: ${n.what}`
  // what was left out is shown until dismissed: a slow opening could outlast the timer
  notify(
    () => {
      const items = [...new Set(notes.map(text))]
      return items.length
        ? t('compositionLeftOut', { name, items: items.join(', ') })
        : t('compositionOpened', { name })
    },
    false,
    undefined,
    { stay: notes.length > 0 },
  )
}

/** Open a file in a tab, or show the tab it is in; `background` leaves the active tab. */
export async function openFile(
  opened: OfficeFile,
  /** `kind`: open it there as it is, whatever its type (Open a file as hex, viewers.md) */
  options: { background?: boolean; kind?: EditorKind } = {},
): Promise<Tab | undefined> {
  const show = !options.background
  const chosen = options.kind
  notifyNotKept(opened.id)
  // a template opens as a new, unnamed document; so does a HyperFrames composition, as a
  // new video (docs/spec/video.md, 5, Import)
  let template = !chosen && isTemplate(opened.name)
  let file = opened
  try {
    if (template) file = await (await import('../../templates')).fromTemplate(opened)
    // a composition opens as a new video only with Video on (video.md, Feature switch)
    else if (!chosen && FEATURE_VIDEO && /\.(?:html?|zip)$/i.test(opened.name)) {
      const { asComposition, isComposition } = await import('../../hyperframes')
      if (await isComposition(opened)) {
        template = true
        // the design editor imports it as it opens and reports what it left out
        file = asComposition(opened)
        compositionNames.set(file.id, opened.name)
      }
    }
  } catch (error) {
    notify(() => t('openNamedFailed', { name: opened.name, error: messageForError(error) }), error)
    return
  }
  const existing = await findOpenTab(file)
  // the tab that has the file, in whatever editor: its recovery copy is that tab's, never asked about
  if (existing && (!chosen || existing.kind === chosen || existing.file?.id === file.id)) {
    // storage that refuses the look tells nothing: a Save still checks the file itself
    const changed = await changedUnder(existing, file).catch(() => undefined)
    if (changed && !existing.dirty) {
      const { kind, chosen: asChosen } = existing
      const fresh = await reopenTab(existing, kind, changed, { front: show })
      if (fresh) {
        fresh.chosen = asChosen
        notifyStoredCopy(opened)
        return fresh
      }
    } else if (changed)
      notify(() => t('changedOnDiskOpen', { name: existing.title }), false, [], { stay: true })
    if (show) activate(existing.id)
    return existing
  }
  const route = chosen ? { kind: chosen } : await routeFile(file)
  if (!route) {
    notify(() => t('unsupportedType', { name: file.name }), true)
    return
  }
  const { kind, sniffed } = route
  // the bytes, not the name, chose the editor (docs/spec/conversions.md, Unknown files)
  if (sniffed)
    notify(() =>
      t('looksLike', { name: file.name, format: sniffed.label, app: t(`label_${kind}`) }),
    )
  try {
    // storage that refused the file's copy can refuse this read too: there is no recovery copy
    const recovery = await platform.autosave.get(file.id).catch((error: unknown) => {
      if (!platform.files.notKept?.(opened.id)) throw error
      return undefined
    })
    if (hasRecoveryChanges(file, recovery)) {
      let discard = false
      const recover = await askConfirmAnswer({
        message: t('recoveryAvailable', { name: file.name }),
        confirm: t('restore'),
        other: { label: t('discardRecovery'), pick: () => (discard = true) },
      })
      if (recover) {
        const id = crypto.randomUUID()
        const saved = { id, kind, fileId: file.id, title: file.name, dirty: true }
        return await restoredTab(kind, file, recovery, saved, show)
      }
      // closed or replaced by a newer question: nothing opens, as edits in the file would
      // replace the copy, and opening the file asks again
      if (!discard) return
      await removeCopies(undefined, [{ file: recovery!, rev: 0 }])
    }
    const tab = createTab(kind, file, undefined, show)
    notifyStoredCopy(opened)
    if (chosen) tab.chosen = true
    if (template) {
      tab.named = false
      tab.seedFromFile()
    }
    // a composition is a video before the editor has imported it (its tile and colour)
    if (compositionNames.has(file.id)) tab.docKind = 'video'
    return tab
  } catch (error) {
    notify(() => t('openNamedFailed', { name: file.name, error: messageForError(error) }), error)
  }
}

/**
 * The recent files being opened, so a double click opens a file once: the tab shown when each
 * was clicked, and its notice while it is read for long.
 */
const openingRecent = new Map<string, { from: string; say?: () => void }>()
/** a file read for longer than this says that it is opening */
const SLOW_OPEN_MS = 1000

/** Open a file of the recent list, whose bytes are read only now (shell.md, Recent files). */
export async function openRecent(
  { id, name }: { id: string; name: string },
  /** Open with: this editor, from now on for its format */
  kind?: EditorKind,
): Promise<void> {
  const running = openingRecent.get(id)
  if (running) return running.say?.()
  const entry: { from: string; say?: () => void } = { from: workspace.active }
  openingRecent.set(id, entry)
  const stop = new AbortController()
  const givenUp = new Promise<'given up'>((resolve) => {
    stop.signal.onabort = () => resolve('given up')
  })
  const key = `opening:${id}`
  let slow = false
  const say = () => {
    const text = () => `${name}: ${t('statusOpening')}`
    const cancel = { label: () => t('cancel'), run: () => stop.abort() }
    notify(text, false, cancel, { key })
  }
  const timer = setTimeout(() => {
    slow = true
    entry.say = say
    say()
  }, SLOW_OPEN_MS)
  try {
    const read = platform.files.get(id, { ask: true, signal: stop.signal })
    const file = await Promise.race([read, givenUp]).finally(() => {
      clearTimeout(timer)
      delete entry.say
      if (slow) dismiss(key)
    })
    if (file === 'given up') return
    // whoever went to another tab meanwhile stays there
    const { active } = workspace
    const background = slow && active !== entry.from
    if (!file) await refreshRecent()
    else if (kind) await openFileWith(file, kind, { background })
    else await openFile(file, { background })
    // the others clicked there follow to the tab this one showed
    for (const other of openingRecent.values())
      if (!background && other.from === active) other.from = workspace.active
  } catch (error) {
    notify(() => t('openNamedFailed', { name, error: messageForError(error) }), error)
  } finally {
    openingRecent.delete(id)
  }
}

let opening = false

export async function openFiles(
  accept = supportedExtensions,
  /**
   * a blank tab the first file takes the place of while it is still blank (the Image start
   * card's Open image…, docs/spec/image-editor.md, Start card)
   */
  into?: Tab,
): Promise<void> {
  if (opening) return
  opening = true
  try {
    const files = await platform.files.open({ accept, multiple: true })
    for (const [index, file] of files.entries()) {
      // the first file takes a still-blank tab's place and its history entry (no Back to it)
      const here = index === 0 && into?.untouched && !into.dirty && !into.closed ? into : undefined
      const tab = await openFile(file, here ? { background: true } : {})
      if (!here || !tab) continue
      // its entry only while the blank tab was still the one shown (replaceTab then shows the
      // file); another tab shown meanwhile keeps its entry, and the file gets one of its own
      // ("shown": the active tab with its own address current, no overlay such as Settings on
      // top), checked once every pending traversal has landed
      const replaced = tab !== here && (await replaceTab(here, tab))
      // Settings opened while the file was read closes first: the file shows at its own
      // address, never under the Settings dialog (review round 4)
      if (ui.settingsOpen) await settingsClosed()
      await historyStep(() => {
        if (replaced && workspace.active === tab.id && location.hash === `#/${here.id}`)
          history.replaceState(null, '', `#/${tab.id}`)
        else activate(tab.id)
      })
    }
    // not waited for, so Open works again at once
    void refreshRecent()
  } catch (error) {
    if (!isPlatformCancellation(error))
      notify(() => t('openFailed', { error: messageForError(error) }), error)
  } finally {
    opening = false
  }
}

/**
 * A viewer or editor chosen on the Other viewers/editors page, or a viewer by its new link
 * (docs/spec/viewers.md, Shell): the picker asks for that kind's formats and the files open in it. Cancelling
 * leaves everything as it was.
 */
export async function openFilesIn(kind: EditorKind): Promise<void> {
  if (opening) return
  opening = true
  try {
    // a viewer with no formats of its own (the hex viewer) takes any file, as it is
    const any = !editors[kind].extensions.length
    const files = await platform.files.open({
      accept: editors[kind].extensions.map((extension) => `.${extension}`),
      multiple: true,
    })
    for (const file of files)
      if (any) await openFile(file, { kind })
      else if (editorChoiceFor(file.name)?.editors.includes(kind)) await openFileWith(file, kind)
      else await openFile(file)
    void refreshRecent()
  } catch (error) {
    if (!isPlatformCancellation(error))
      notify(() => t('openFailed', { error: messageForError(error) }), error)
  } finally {
    opening = false
  }
}

export async function acceptDroppedFiles(files: File[]): Promise<void> {
  for (const file of files) {
    let kind = fileKind(file.name, file.type)
    if (!kind) {
      const bytes = new Uint8Array(await file.arrayBuffer().catch(() => new ArrayBuffer(1)))
      kind = (await routeFile({ name: file.name, mimeType: file.type, bytes }))?.kind
    }
    if (!kind) {
      notify(() => t('unsupportedType', { name: file.name }), true)
      continue
    }
    try {
      await openFile(await platform.files.fromFile(file))
    } catch (error) {
      notify(() => t('readFailed', { name: file.name, error: messageForError(error) }), error)
    }
  }
  await refreshRecent()
}

/**
 * File › Open folder… in the desktop app (docs/spec/shell.md, New and Open with): the picked
 * package folder opens in a tab; another folder says it is not one.
 */
export async function openFolder(): Promise<void> {
  if (opening) return
  opening = true
  try {
    for (const file of (await platform.files.openFolder?.()) ?? []) await openFile(file)
    void refreshRecent()
  } catch (error) {
    if (!isPlatformCancellation(error))
      notify(() => t('openFailed', { error: messageForError(error) }), error)
  } finally {
    opening = false
  }
}

/**
 * Dropped folders (docs/spec/gladdoc.md, Folder form): a package folder opens as its
 * package; any other folder says it is not one.
 */
export async function acceptDroppedFolders(handles: Promise<unknown>[]): Promise<void> {
  for (const pending of handles) {
    try {
      const handle = (await pending) as
        Parameters<typeof platform.files.openHandles>[0][number] | null
      if (!handle) continue
      for (const file of await platform.files.openHandles([handle])) await openFile(file)
    } catch (error) {
      notify(() => t('openFailed', { error: messageForError(error) }), error)
    }
  }
  await refreshRecent()
}

/**
 * Files and, in the desktop app, document folders the system handed over (a PWA file
 * handler or a desktop file association), one at a time as dropped folders are: one that
 * cannot open says why and leaves the others to open.
 */
export async function openFromSystem(
  handles: Parameters<typeof platform.files.openHandles>[0],
): Promise<void> {
  for (const handle of handles) {
    try {
      for (const file of await platform.files.openHandles([handle])) await openFile(file)
    } catch (error) {
      notify(() => t('openFailed', { error: messageForError(error) }), error)
    }
  }
}
