// SPDX-License-Identifier: Apache-2.0
// Closing, reopening, renaming, duplicating and creating tabs; an editor's download.
import {
  type DesignBlank,
  type EditorKind,
  type OfficeFile,
  copyOfficeFile,
  platform,
  questionsOf,
} from '@gladoffice/platform'
import { FEATURE_SVG } from '@gladoffice/platform/features'
import { endSheetsEngines } from '@gladoffice/platform/native-sheets-engines'
import {
  NEW_DECK,
  editorChoiceFor,
  gladKind,
  hasTemplates,
  isViewer,
  savesFile,
  rememberEditor,
  tileKind,
} from '../../file-kind'
import {
  type SessionTab,
  Tab,
  activate,
  findTab,
  linkedTabs,
  moveTab,
  refusedElsewhere,
  requests,
  restoredTab,
  scheduleSession,
  workspace,
} from './state.svelte'
import type { SaveTypeChoice } from '@gladoffice/ui/file-menu-host'
import type { ShellToEditor } from '../../protocol'
import { cloudHere } from '../../cloud/here'
import { askClose, askConfirm } from '../dialogs.svelte'
import {
  autosave,
  baseOf,
  captureTab,
  copiesOf,
  recoveryCopy,
  removeCopies,
  removeOwnRecovery,
  saveTab,
} from './save'
import { contentDigest } from './editor'
import { copyTitle, fileNameFor, renamedTitle, stemOf } from '../../doc-name'
import { currentLang, t } from '../../i18n/runtime.svelte'
import { downloadEditor } from '../../prefetch'
import { messageForError } from '../error-message'
import { handed } from '../handed-article.svelte'
import { notify } from '../notices.svelte'
import { openFile } from './open'
import { recordEditorUse } from '../../editor-use'
import { saveTypeChoices } from '../../save-format-label'
import { templateEditor } from '../../template-counts'
import { refreshRecent } from './recent'
import { saveBeforeClose } from '../../recovery'
import { ui } from '../ui.svelte'

type CloseOptions = {
  discard?: boolean
  carried?: boolean
  keepRecovery?: boolean
  noDiscard?: boolean
  linkedAsked?: boolean
  canClose?: () => boolean
}

let closing = false
/**
 * Close a tab; `discard` drops unsaved changes without asking (an AI told to discard them);
 * `carried`: they go on in the tab that reopens in its place, so closing asks nothing of them;
 * `keepRecovery`: that tab opens this one's recovery copy, which stays; `noDiscard`: the
 * question offers only Save or Cancel; `linkedAsked`: the linked tabs' question was answered.
 * Return the closed tab's foreground status, or undefined if it stayed open.
 */
export async function closeTab(tab: Tab, options: CloseOptions = {}): Promise<boolean | undefined> {
  if (tab.closed || tab.closing || tab.saveRunning || closing) return
  // a long action that closing would stop asks first (shell.md, Long actions)
  if (tab.busy && !options.discard) {
    closing = true
    const close = await askConfirm({
      title: t('closeTab', { name: tab.title }),
      message: tab.busy,
      confirm: t('linkedCloseAnyway'),
    }).finally(() => (closing = false))
    if (!close || tab.closed) return
  }
  // a host whose linked tabs have unsaved changes asks first (shell.md, Linked tabs)
  const unsavedLinks = workspace.tabs.filter(
    (other) => other.link?.hostId === tab.id && other.dirty,
  )
  if (unsavedLinks.length && !options.discard && !options.linkedAsked) {
    closing = true
    const close = await (
      await linkedTabs()
    )
      .confirmCloseHost(tab, unsavedLinks)
      .finally(() => (closing = false))
    if (!close || tab.closed) return
  }
  if (options.canClose?.() === false) return
  if (tab.dirty && !options.carried && !options.keepRecovery) {
    closing = true
    const answer = options.discard
      ? 'discard'
      : await askClose(tab.title, tileKind(tab.kind, tab.docKind), {
          discard: !options.noDiscard,
        }).finally(() => (closing = false))
    closing = false
    if (answer === 'cancel' || options.canClose?.() === false) return
    if (answer === 'save') {
      const saved = await saveBeforeClose(
        () => saveTab(tab),
        () => tab.dirty,
      )
      if (!saved || options.canClose?.() === false) return
    } else {
      tab.closing = true
      try {
        // only this tab's copy: another window may hold newer work on the same file
        await tab.recovery.discard(() => removeCopies(tab, copiesOf(tab)))
      } catch (error) {
        notify(() => t('removeRecoveryFailed', { error: messageForError(error) }), true)
        tab.closing = false
        // the tab stays, with what its editor took meanwhile: nothing opens apart (review r7)
        tab.libraryTakenWhileClosing = []
        return
      }
    }
  } else if (copiesOf(tab).length && !options.keepRecovery) {
    // Only this tab's last capture can be discarded; another window may have replaced it.
    tab.closing = true
    try {
      await tab.recovery.discard(() => removeCopies(tab, copiesOf(tab)))
    } catch (error) {
      notify(() => t('removeRecoveryFailed', { error: messageForError(error) }), true)
    }
  }
  // asked again: the editor took edits while the recovery copy was removed
  if (options.canClose?.() === false) return copyAgain(tab)
  tab.closing = true
  const copying = tab.recovery.running && !options.keepRecovery
  await tab.agentMount?.dispose()
  const wasActive = workspace.active === tab.id
  removeTab(tab)
  // a first copy still being made goes once it is written; the close never waits for its editor
  if (copying) void tab.recovery.discard(() => removeCopies(tab, copiesOf(tab))).catch(() => {})
  return wasActive
}

/** A tab that stays open though its recovery copy went, or became the reopened tab's. */
function copyAgain(tab: Tab): undefined {
  tab.closing = false
  if (tab.copy) tab.copy = { ...tab.copy, rev: -1 }
  tab.recovery.resume()
  void (tab.dirty ? autosave(tab) : removeOwnRecovery(tab))
}

/** Teardown is best effort after the tab-list commit; it cannot undo removal. */
function finalizeRemovedTab(tab: Tab): void {
  const safely = (action: () => unknown) => {
    try {
      action()
    } catch {
      /* Continue disposing the other resources. */
    }
  }
  safely(() => tab.recovery.close())
  clearTimeout(tab.autosaveTimer)
  clearTimeout(tab.loadingTimer)
  clearTimeout(tab.openingTimer)
  safely(() => tab.send({ type: 'dispose' }))
  safely(() => tab.channel?.close())
  // the frame is gone before its `dispose` runs: its native spreadsheet engines end here
  if (tab.sheetsEngines?.size) void endSheetsEngines(tab.sheetsEngines)
  // library items its editor never answered, or took during the close, open as new files
  // (libraries.md, 3)
  const pending = [...tab.libraryPending.values(), ...tab.libraryTakenWhileClosing]
  tab.libraryPending.clear()
  tab.libraryTakenWhileClosing = []
  if (pending.length)
    // in the background: the user is closing a tab, never taken elsewhere (review r8)
    void import('../library-fallback').then(({ libraryItemRefused }) =>
      pending.forEach((item) => libraryItemRefused(item, false)),
    )
  for (const [id, request] of requests) {
    if (request.tabId !== tab.id) continue
    clearTimeout(request.timer)
    request.reject(new Error(t('tabClosed')))
    requests.delete(id)
  }
}

/** Called after user close approval. */
function removeTab(tab: Tab): void {
  if (tab.closed) return
  tab.closed = true
  workspace.tabs = workspace.tabs.filter((other) => other !== tab)
  finalizeRemovedTab(tab)
  if (workspace.tabs.some((other) => other.link?.hostId === tab.id))
    void linkedTabs().then((linked) => linked.hostClosed(tab))
  if (workspace.active === tab.id) activate(workspace.tabs.at(-1)?.id ?? 'home')
  scheduleSession()
}

/**
 * Close a tab (asking about unsaved changes) and put the one `open` makes in its place. That one
 * takes the front when the old one had it, or with `front` (Home's Open with) when nothing else
 * was chosen meanwhile.
 */
async function replaceBy(
  tab: Tab,
  options: CloseOptions & { front?: boolean },
  open: (front: () => boolean) => Tab | Promise<Tab>,
): Promise<Tab | undefined> {
  const index = workspace.tabs.indexOf(tab)
  const wasActive = await closeTab(tab, options)
  if (wasActive === undefined) return
  const shown = workspace.active
  const next = await open(() => wasActive || (!!options.front && workspace.active === shown))
  moveTab(next, index)
  return next
}

/**
 * The document goes on in `next`, which opened its last `saved` content, an older `version` or its
 * unsaved `work` (docs/spec/shell.md, A tab that takes another's place). Read once the old tab
 * has closed, as a Save in its question changes them.
 */
function goOn(tab: Tab, next: Tab, content: 'saved' | 'version' | 'work'): Tab {
  // where the document belongs, whatever `next` opened of it
  const { title, named, renamed, seed, seedIsRecovery, firstVersion, link, asks } = tab
  Object.assign(next, { title, named, renamed, seed, seedIsRecovery, firstVersion, link, asks })
  if (!tab.file) next.file = undefined
  if (!tab.file || content !== 'saved') next.base = tab.base
  // the document holds their work: its next copy or save makes them obsolete
  next.handed = tab.handed.map(({ file }) => ({ file, rev: next.editRev }))
  // what only the content this tab opened asks goes with it
  if (content !== 'work' && asks) {
    next.asks = { ...asks, restoredFrom: undefined }
    // a version may still lack what the file holds
    if (content === 'saved' && asks.saveAsFirst === 'opened') delete next.asks.saveAsFirst
  }
  return next
}

/** A tab reopens in its place on what its document was last saved as, or on another file, `from`. */
export async function reopenTab(
  tab: Tab,
  kind: EditorKind,
  from?: OfficeFile,
  options: CloseOptions & { front?: boolean } = {},
): Promise<Tab | undefined> {
  // its own file, else the seed it started from (never a recovery copy: shell.md, Save state)
  const file = from ?? tab.file ?? tab.seed
  if (!file) return
  // a restored never-saved tab has no start to reopen: a Discard would reopen the restored text
  const noDiscard = !from && !tab.file && tab.seedIsRecovery
  return replaceBy(tab, { ...options, noDiscard }, async (front) => {
    if (from) return createTab(kind, from, undefined, front())
    // a Save in the close question may have given it a file; after Restore or Inspect document
    // `file` holds the work just discarded, and `base` what the file holds
    const own = tab.file
    const base = await tab.base?.bytes
    const stored = own && !base ? await platform.files.get(own.id).catch(() => undefined) : own
    const saved = own && { ...own, bytes: base ?? (stored ?? own).bytes }
    const next = goOn(tab, createTab(kind, saved ?? file, undefined, front()), 'saved')
    // a seeded tab stays unsaved if its document exists in no file
    if (!own && tab.savedRev < 0) next.dirty = true
    return next
  })
}

/**
 * The tab reopens in its place on `file`, unsaved (version-history.md, Restore;
 * office-hidden-data.md, Editors): it keeps its file, name and place, and a pending Save As,
 * so its next save never overwrites the file under an old name. `carried`: `file` holds the
 * tab's unsaved changes, so closing it asks nothing of them.
 */
export async function reopenUnsaved(
  tab: Tab,
  file: OfficeFile,
  options: CloseOptions = {},
): Promise<Tab | undefined> {
  const own = tab.file
  if (!own || tab.closed || tab.closing || tab.saveRunning) return
  // its unsaved work would take the place of the editing window's recovery copy (shell.md, Same
  // file in several windows)
  if (refusedElsewhere(tab)) return
  let copy: OfficeFile | undefined
  if (options.carried) {
    // the work it goes on with takes the place of its copy in one write: a crash finds either
    await tab.recovery.pause()
    copy = recoveryCopy(tab, { ...file, id: tab.docId ?? own.id, name: own.name })
    // without a copy it opens all the same, as every tab does
    await platform.autosave.put(copy).catch(() => (copy = undefined))
    if (copy) tab.copy = { file: copy, rev: tab.editRev }
  }
  const next = await replaceBy(tab, { ...options, keepRecovery: !!copy }, (front) => {
    const { id, name } = tab.file!
    const next = createTab(tab.kind, { ...file, id, name }, undefined, front())
    goOn(tab, next, options.carried ? 'work' : 'version')
    next.dirty = next.edited = true
    if (copy) next.copy = { file: copy, rev: next.editRev }
    return next
  })
  if (!next && options.carried && !tab.closed) copyAgain(tab)
  return next
}

/** Open a file in its format's other editor, and open that format there from now on. */
export async function reopenIn(tab: Tab, kind: EditorKind, front = false): Promise<void> {
  // the format is the file's as opened: an editor may keep it as something else (Sheets
  // keeps a CSV as a workbook), and the other editor gets the file as it was opened
  const opened = tab.source ?? tab.file ?? tab.seed
  const choice = opened && editorChoiceFor(opened.name)
  const keptAs = tab.file && choice && !choice.test(tab.file.name)
  const file = keptAs ? opened : tab.file
  await reopenTab(tab, kind, keptAs ? opened : undefined, { front })
  if (choice && workspace.tabs.some((other) => other.kind === kind && other.file?.id === file?.id))
    rememberEditor(choice, kind)
}

/**
 * What a tab's File menu offers (docs/spec/shell.md, New and Open with): New from template…
 * in an editor with a template library, and the editors of the document's format as
 * opened, when more than one opens it.
 */
export function fileMenuState(
  tab: Tab,
): Omit<Extract<ShellToEditor, { type: 'file-menu' }>, 'type'> {
  const opened = tab.source ?? tab.file ?? tab.seed
  const editors = (opened && editorChoiceFor(opened.name)?.editors) || []
  return {
    fromTemplate: hasTemplates(tileKind(tab.kind, tab.docKind)),
    // New from X…: the SVG Vector editor opens an SVG asset as a new document (svg-editor.md,
    // SVG assets), the Image editor a library picture (image-editor.md, Image library)
    ...(FEATURE_SVG && tab.kind === 'svg' ? { newFrom: 'asset' as const } : {}),
    ...(tab.kind === 'image' ? { newFrom: 'imageLibrary' as const } : {}),
    openWith: editors.includes(tab.kind)
      ? editors.map((kind) => ({ kind, label: t(`label_${kind}`), current: kind === tab.kind }))
      : [],
    // a viewer never saves its file: no versions (docs/spec/version-history.md)
    ...(!savesFile(tab.kind) ? {} : { versionHistory: t('versionHistoryMenu') }),
    // a document in a git folder (docs/spec/git-folder.md, Save with note)
    ...(tab.inGitFolder && savesFile(tab.kind) ? { saveWithNote: t('saveWithNoteMenu') } : {}),
    // a package folder: the desktop app only, never a browser (shell.md, New and Open with)
    ...(platform.app === 'desktop' ? { openFolder: t('openFolderMenu') } : {}),
    ...(cloudHere ? { cloud: { open: t('openFromCloudMenu'), save: t('saveToCloudMenu') } } : {}),
    // the types Save As lists, as the command search's "Save as <type>" entries
    // (docs/spec/command-search.md, Save as and export types); a viewer has no search
    ...(isViewer(tab.kind) ? {} : saveTypesOffer(tab)),
    ...(hiddenDataKind(tab) ? { inspectDocument: t('inspectDocumentMenu') } : {}),
    ...(tab.kind === 'docs' ? { publishArticle: t('publishArticleMenu') } : {}),
  }
}

/** `{ saveTypes }` for a tab whose Save As asks for a type, else nothing. */
function saveTypesOffer(tab: Tab): { saveTypes?: SaveTypeChoice[] } {
  const saveTypes = saveTypeChoices(tab.kind, tab.saveFormats)
  return saveTypes ? { saveTypes } : {}
}

/** the Office package formats each editor saves as itself, by editor */
const OFFICE_PACKAGES = {
  docs: ['docx', /\.do[ct][xm]$/i],
  sheets: ['xlsx', /\.xl[st][xm]$/i],
  slides: ['pptx', /\.pp(?:tx|tm|sx)$/i],
} as const

/**
 * The package kind Inspect document… reads for a tab: Docs, Sheets or Slides with a Word,
 * Excel or PowerPoint file (docs/spec/office-hidden-data.md, Editors); none before the first
 * save (a new document's tab holds the background copy of it, which is no saved package: it
 * is neither `named` nor `fromFile` until a save or a file gives it a real name), nor for a
 * file the editor saves in another format (.odt, .csv, .ppt…).
 */
export function hiddenDataKind(tab: Tab): 'docx' | 'xlsx' | 'pptx' | undefined {
  const entry = OFFICE_PACKAGES[tab.kind as keyof typeof OFFICE_PACKAGES]
  const real = tab.named || tab.fromFile
  return entry && real && tab.file && entry[1].test(tab.file.name) ? entry[0] : undefined
}

/** File › Inspect document…: the shell's dialog for the tab, loaded on its first open. */
export function openInspectDocument(tab: Tab): void {
  if (!hiddenDataKind(tab)) return
  if (workspace.active !== tab.id) activate(tab.id)
  ui.inspectDocument = tab.id
}

/** File › Publish as article…: the document as it is now goes to the content manager. */
export async function publishArticle(tab: Tab): Promise<void> {
  if (tab.kind !== 'docs') return
  try {
    const { bytes, name } = await captureTab(tab, 'docx', true)
    handed.file = new File([bytes as BlobPart], fileNameFor(tab.title, name, tab.named))
    location.hash = '#/content'
  } catch (error) {
    notify(() => messageForError(error), error)
  }
}

/** File › Open with: the tab's document in another editor of its format, remembered. */
export async function openWith(tab: Tab, kind: EditorKind, front = false): Promise<void> {
  const opened = tab.source ?? tab.file ?? tab.seed
  const choice = opened && editorChoiceFor(opened.name)
  if (!choice?.editors.includes(kind) || kind === tab.kind) return
  await reopenIn(tab, kind, front)
}

/**
 * Home's Open with on a recent file: the file in the chosen editor of its format, which
 * the format opens in from now on; a file already open in a tab reopens in its place.
 */
export async function openFileWith(
  file: OfficeFile,
  kind: EditorKind,
  options: { background?: boolean } = {},
): Promise<void> {
  const choice = editorChoiceFor(file.name)
  if (!choice?.editors.includes(kind)) return
  const open = workspace.tabs.find((tab) => tab.file?.id === file.id)
  if (open) {
    if (open.kind === kind) await openFile(file, { kind, ...options })
    else await openWith(open, kind, !options.background)
    return
  }
  rememberEditor(choice, kind)
  await openFile(file, options)
}

/**
 * `next` takes `old`'s place in the strip and `old` closes: a blank tab a library item or the
 * Image start card's Open image… reuses (docs/spec/libraries.md, 3; image-editor.md, Start
 * card). False, and both stay, when `old` is no longer blank (edited, closed).
 */
export async function replaceTab(old: Tab, next: Tab): Promise<boolean> {
  // checked at the last moment: an edit made while the item or file loaded is never discarded
  if (old === next || old.closed || old.dirty || !old.untouched || old.saveRunning) return false
  const index = workspace.tabs.indexOf(old)
  // `next` is shown first, so closing `old` moves to no other tab (and adds no history entry)
  const shown = workspace.active === old.id
  if (shown) activate(next.id, false)
  // a close the tab refused (a save under way) leaves both: the caller treats it as no reuse
  if ((await closeTab(old, { discard: true })) === undefined || !old.closed) {
    if (shown) activate(old.id, false)
    return false
  }
  moveTab(next, index)
  return true
}

/** File › New and New from template… (new-link.svelte.ts, loaded with Home). */
export async function fileMenuNew(tab: Tab | undefined, fromTemplate: boolean): Promise<void> {
  // a viewer has no new document (docs/spec/viewers.md, The viewer frame)
  if (!tab || isViewer(tab.kind)) return
  const { newLike, newFromTemplateLike } = await import('../new-link.svelte')
  if (fromTemplate) newFromTemplateLike(tab)
  else newLike(tab)
}

/**
 * File › Version history…: the shell's dialog for the tab (docs/spec/version-history.md),
 * loaded on its first open; a viewer never saves its file, so it keeps no versions.
 */
export function openVersionHistory(tab: Tab): void {
  if (!savesFile(tab.kind)) return
  if (workspace.active !== tab.id) activate(tab.id)
  ui.versionHistory = tab.id
}

/** File › Rename… or the tab menu's Rename: the tab's name becomes a field (Header.svelte). */
export function beginRename(tab: Tab): void {
  if (workspace.active !== tab.id) activate(tab.id)
  ui.renaming = tab.id
}

/**
 * Give the tab the name the user typed (docs/spec/shell.md, Header › Tabs › Names): the
 * tab, the editor, the session and the next save take it at once, and so does the stored
 * copy; a file on disk takes it in the desktop app and keeps its own in a browser.
 */
export async function renameTab(tab: Tab, input: string): Promise<void> {
  const title = renamedTitle(tab.title, input, tab.named)
  if (!title || title === tab.title) return
  tab.title = title
  tab.renamed = true
  tab.send({ type: 'rename', name: stemOf(title, tab.named) })
  scheduleSession()
  const file = tab.file
  if (!file) return
  const name = fileNameFor(title, file.name, tab.named)
  tab.file = { ...file, name }
  await (tab.renaming = storeName(tab, file, name, title))
  void refreshRecent()
}

async function storeName(tab: Tab, file: OfficeFile, name: string, title: string): Promise<void> {
  try {
    const outcome = (await platform.files.rename?.(file.id, name)) ?? 'none'
    // a save that ran until then has given the tab the name it wrote
    if (outcome === 'renamed' && tab.file?.id === file.id) {
      tab.file = { ...tab.file, name }
      tab.title = title
    }
    if (outcome === 'save-as') {
      tab.asks = { ...tab.asks, saveAsFirst: true }
      const notice = platform.app === 'desktop' ? 'renameSavesAnewDesktop' : 'renameSavesAnew'
      notify(() => t(notice, { name }))
    }
  } catch (error) {
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
  }
}

/**
 * The tab menu's Duplicate: the document as it is now, in a new unsaved tab beside it
 * named "… (copy)", with no file behind it (docs/spec/shell.md, Tab menu).
 */
export async function duplicateTab(tab: Tab): Promise<Tab | undefined> {
  let capture: OfficeFile
  try {
    const {
      notices: _notices,
      saveAsFormat: _format,
      firstTitle: _title,
      ...file
    } = await captureTab(tab)
    capture = file
  } catch (error) {
    notify(() => t('duplicateFailed', { name: tab.title, error: messageForError(error) }), true)
    return
  }
  const title = copyTitle(tab.title, tab.named, (name) => t('copyName', { name }))
  const copy = createTab(tab.kind, {
    ...capture,
    id: crypto.randomUUID(),
    name: fileNameFor(title, capture.name, tab.named),
    lastModified: Date.now(),
  })
  copy.title = title
  copy.named = tab.named
  copy.renamed = true
  copy.dirty = true
  // never saved: its first save asks where and, in another format, makes the file its own
  copy.seedFromFile()
  // it lacks what the document lost as it opened, and may be saved over that file by hand
  const saveAsFirst = tab.lost ? 'opened' : tab.asks?.saveAsFirst
  if (saveAsFirst) copy.asks = { saveAsFirst }
  copy.fromFile = tab.fromFile
  copy.docKind = tab.docKind
  copy.openedAs = undefined
  copy.source = undefined
  moveTab(copy, workspace.tabs.indexOf(tab) + 1)
  return copy
}

/** Close these tabs one after another, each asking about its changes; Cancel stops there. */
async function closeTabs(tabs: Tab[]): Promise<void> {
  for (const tab of tabs) {
    await closeTab(tab)
    if (findTab(tab.id)) return
  }
}
/** The tab menu's Close other tabs. */
export const closeOtherTabs = (tab: Tab): Promise<void> =>
  closeTabs(workspace.tabs.filter((other) => other !== tab))
/** The tab menu's Close tabs to the right (in the strip's order). */
export const closeTabsToTheRight = (tab: Tab): Promise<void> =>
  closeTabs(workspace.tabs.slice(workspace.tabs.indexOf(tab) + 1))
/** The tab menu's Close all tabs (in the strip's order, this one included); Home shows after. */
export const closeAllTabs = (): Promise<void> => closeTabs([...workspace.tabs])

/** Close a tab that failed to start and open the same file again. */
export function retryTab(tab: Tab): void {
  const { file, seed, copy, kind, template, blank, templateLang, dirty } = tab
  // its editor never showed the recovery copy, so nothing is lost: the copy opens again
  void replaceBy(tab, { keepRecovery: !!copy }, () => {
    if (copy?.file.asNew) {
      const { title, renamed } = tab
      const saved = { id: crypto.randomUUID(), kind, fileId: copy.file.id, title, dirty, renamed }
      return restoredTab(kind, file, copy.file, saved, true)
    }
    const next = createTab(kind, file ?? seed, undefined, true, template, blank, templateLang)
    goOn(tab, next, 'work')
    if (copy) next.copy = { file: copy.file, rev: next.editRev }
    next.sources = tab.sources
    next.dirty = dirty
    next.edited = tab.edited || tab.editRev > 0
    return next
  })
}

export function createTab(
  kind: EditorKind,
  file?: OfficeFile,
  saved?: SessionTab,
  activateOnCreate = true,
  template?: string,
  blank?: DesignBlank,
  templateLang?: string,
): Tab {
  if (file) {
    const existing = workspace.tabs.find((tab) => tab.docId === file.id)
    if (existing) {
      if (activateOnCreate) activate(existing.id)
      return existing
    }
  }
  // the installed app's metered prefetch follows this browser's own use (shell.md, Home)
  if (!saved) recordEditorUse(kind)
  const tab = new Tab(
    saved?.id ?? crypto.randomUUID(),
    kind,
    // a viewer always holds a file (docs/spec/viewers.md, The viewer frame)
    saved?.title ?? file?.name ?? t(isViewer(kind) ? `label_${kind}` : `untitled_${kind}`),
    // A file from a reactive list (Home's recent files) is a $state proxy, which
    // postMessage cannot clone: the editor frame would never initialize.
    file && copyOfficeFile(file),
    saved?.dirty ?? false,
  )
  tab.renamed = !!saved?.renamed
  if (saved) tab.asks = questionsOf(saved)
  tab.template = template
  tab.templateLang = template ? templateLang : undefined
  // a new deck, however it was started, is named as its tab (docs/spec/editors.md)
  tab.blank =
    blank ??
    (kind === 'slides' && !file && !template
      ? { ...NEW_DECK, name: t('untitled_slides') }
      : undefined)
  if (tab.blank?.name && !saved) tab.title = tab.blank.name
  tab.docKind = tab.blank?.kind ?? (kind === 'design' && file ? gladKind(file.bytes) : undefined)
  // an opened file has a real name; a blank document keeps "Untitled …", and so does one
  // made from a template (shell.md, Names never come from a template)
  tab.named = !!file && !saved
  tab.fromFile = !!file && !template
  tab.untouched = !file && !template && !saved
  if (file && !saved)
    tab.openedAs = {
      name: file.name,
      lastModified: file.lastModified,
      size: file.bytes.byteLength,
      digest: contentDigest(tab.file!.bytes),
    }
  if (tab.file) tab.base = baseOf(tab.file.bytes)
  // only formats two editors open need the original (a copy of each would double memory)
  if (file && !saved && editorChoiceFor(file.name)) tab.source = copyOfficeFile(file)
  workspace.tabs.push(tab)
  armLoading(tab)
  startDownload(tab)
  if (activateOnCreate) activate(tab.id)
  return tab
}

/**
 * A new document from a template (Home's gallery, a template link, the workspace control):
 * "Untitled …" of the template's kind, as a blank of that kind, never the template's name
 * (docs/spec/shell.md, Names never come from a template).
 */
export function createTemplateTab(
  meta: { id: string; category: string; width?: number; height?: number },
  activateOnCreate = true,
  templateLang?: string,
  project?: DesignBlank['project'],
): Tab {
  const name = t(`untitled_${templateEditor(meta.category)}`)
  // the editor takes the template's own size and reads only the name here; a library index
  // entry (a deep link, the control API) carries no size
  const blank = {
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    name,
    ...(project ? { project } : {}),
  }
  return createTab('design', undefined, undefined, activateOnCreate, meta.id, blank, templateLang)
}

/** "Downloading the Spreadsheet editor… 45%", in the current language and number format. */
export function downloadCaption(tab: Tab): string {
  const share = new Intl.NumberFormat(currentLang(), { style: 'percent' }).format(tab.download ?? 0)
  return `${t('downloadingEditor', { name: t(`label_${tab.kind}`) })} ${share}`
}

/**
 * An editor not loaded in 15 s gets the failure panel. Each download progress report
 * restarts the limit (docs/spec/shell.md, Opening); it ends when the editor starts.
 * Any file the page finishes downloading restarts it too: on a slow connection the
 * editor's files can wait behind the page's own (docs/spec/quality.md, Bad networks).
 */
function armLoading(tab: Tab): void {
  watchPageDownloads()
  clearTimeout(tab.loadingTimer)
  tab.loadingTimer = window.setTimeout(() => {
    if (!tab.closed) notOpened(tab, false)
  }, 15_000)
}
/** the failure panel of an editor that has not said why it does not open */
function notOpened(tab: Tab, slow: boolean): void {
  tab.failure = true
  tab.failureSlow = slow
  tab.saveOnMount = undefined
  tab.failureLimit = tab.failureInput = false
  tab.failureStack = tab.failureMessage = undefined
}
/**
 * An editor that has its file and is under the loading screen for three minutes gets the
 * failure panel, whatever it waits for (docs/spec/quality.md, Malformed files). Nothing is
 * stopped: one that opens, or asks the user something, after all removes the panel. While the editor shows a prompt or its
 * own progress the loading screen is lifted, and the watch starts anew when it returns.
 */
export function watchOpening(tab: Tab): void {
  clearTimeout(tab.openingTimer)
  tab.openingTimer = window.setTimeout(() => {
    if (tab.closed || tab.mounted || tab.openingProgress || tab.failure !== undefined) return
    notOpened(tab, true)
  }, 180_000)
}
let pageDownloads: PerformanceObserver | undefined
function watchPageDownloads(): void {
  if (pageDownloads || typeof PerformanceObserver === 'undefined') return
  try {
    pageDownloads = new PerformanceObserver(() => {
      for (const tab of workspace.tabs)
        if (tab.loadingTimer !== undefined && !tab.closed && tab.failure === undefined)
          armLoading(tab)
    })
    pageDownloads.observe({ type: 'resource' })
  } catch {
    /* without resource timing only the download's own progress restarts the limit */
  }
}
export function stopLoading(tab: Tab): void {
  clearTimeout(tab.loadingTimer)
  tab.loadingTimer = undefined
}

/**
 * Download the editor's code. Its share shows once the download has run for 300 ms and,
 * at its pace since its first bytes, has more than a second to go (with no bytes yet,
 * after a second): an editor read from the browser's caches shows nothing.
 */
function startDownload(tab: Tab): void {
  const started = performance.now()
  let share = 0
  let first: { at: number; share: number } | undefined
  const update = () => {
    const now = performance.now()
    if (tab.download === undefined) {
      if (now - started < 300) return
      const moved = first && share > first.share
      if (moved && ((now - first!.at) * (1 - share)) / (share - first!.share) < 1000) return
      if (!moved && now - started < 1000) return
    }
    tab.download = share
  }
  const timers = [300, 1000].map((delay) => window.setTimeout(update, delay))
  tab.downloaded = downloadEditor(tab.kind, (next) => {
    if (!first && next > 0) first = { at: performance.now(), share: next }
    share = next
    update()
    if (tab.loadingTimer !== undefined) armLoading(tab)
  })
    .catch(() => {})
    .finally(() => {
      timers.forEach((timer) => clearTimeout(timer))
      tab.download = undefined
    })
}
