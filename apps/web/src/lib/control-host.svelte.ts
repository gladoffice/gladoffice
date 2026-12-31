// SPDX-License-Identifier: Apache-2.0
// The workspace control's host over the shell's tabs and files (docs/spec/agent-rpc.md,
// Workspace control). Loaded lazily with a tab's agent session.
import {
  isChangedOnDisk,
  mimeTypeForName,
  PlatformError,
  platform,
  type DesignBlank,
  type EditorKind,
} from '@gladoffice/platform'
import type { AgentSessionWorkspace } from '@gladoffice/ai-web/agent-session'
import {
  ControlError,
  createControlSkill,
  createWorkspaceControl,
  type ControlCaller,
  type ControlPlayback,
  type ControlTabInfo,
  type Json,
  type WorkspaceControl,
  type WorkspaceControlHost,
} from '../control'
import { newDocumentTitle } from '../doc-name'
import { editorChoiceFor, homeCategories, recentKind, savesFile } from '../file-kind'
import { hiddenCategory, shownLibrary } from '../template-counts'
import { routeFile } from '../route-file'
import { libraryPieceFile } from './music-library.svelte'
import { findShellControls, showShellControl } from './shell-controls'
import { currentLang, t } from '../i18n/runtime.svelte'
import {
  activate,
  captureTab,
  closeTab,
  controlPlayback,
  createTab,
  createTemplateTab,
  currentTabFormat,
  exportFromEditor,
  findTab,
  markTabSaved,
  openFile,
  recent,
  refreshRecent,
  renameTab,
  replacedFontsOf,
  saveAsReopens,
  saveTab,
  workspace,
  type Tab,
} from './workspace.svelte'

/** How long a new tab's editor may take to start, or to announce its agent surface. */
const START_LIMIT_MS = 60_000
const POLL_MS = 100

/** File › Open with as `file_open`'s editor: one of the file's choices (file-kind.ts). */
function openWith(name: string, editor: string | undefined): EditorKind | undefined {
  if (editor === undefined) return undefined
  const editors = editorChoiceFor(name)?.editors
  if (!editors) throw new ControlError('invalid', `${name} has no Open with choice.`)
  if (!editors.includes(editor as EditorKind))
    throw new ControlError('invalid', `${name} opens with ${editors.join(' or ')}.`)
  return editor as EditorKind
}

function tabOf(tabId: string): Tab {
  const tab = findTab(tabId)
  if (!tab || tab.closed) throw new ControlError('stale', 'The tab was closed.')
  return tab
}

/** What a tab plays, as `tabs_list` shows it (docs/spec/shell.md, Playback control on the tab). */
function playbackOf(tab: Pick<Tab, 'playing' | 'playback'>): ControlPlayback {
  const detail = tab.playback
  return {
    playing: tab.playing,
    paused: !tab.playing && !!detail?.paused,
    ...(detail?.position !== undefined ? { position: detail.position } : {}),
    ...(detail?.length !== undefined ? { length: detail.length } : {}),
    seekable: !!detail?.seekable,
    controls: !!detail,
  }
}

/** Wait until `done` answers something other than undefined; it may throw to stop. */
function poll<T>(done: () => T | undefined, signal?: AbortSignal): Promise<T> {
  const started = Date.now()
  return new Promise<T>((resolve, reject) => {
    const check = () => {
      if (signal?.aborted) return reject(new ControlError('stale', 'The request was canceled.'))
      try {
        const value = done()
        if (value !== undefined) return resolve(value)
      } catch (error) {
        return reject(error)
      }
      if (Date.now() - started > START_LIMIT_MS)
        return reject(new ControlError('timeout', 'The editor did not start in time.'))
      setTimeout(check, POLL_MS)
    }
    check()
  })
}

/** The music library's files, read once per page (docs/spec/music-library.md, Agent tools). */
let libraryFiles: Promise<import('@gladoffice/music-library').LibraryFiles> | undefined
const musicLibraryFiles = () =>
  (libraryFiles ??= import('@gladoffice/music-library').then(
    ({ LibraryFiles }) => new LibraryFiles(),
  ))

const conversing = (tab: Tab) => {
  // a local agent edits through these tools itself (docs/spec/ai-acp.md, Runs and Undo)
  if (tab.agentSession?.local) return false
  const status = tab.agentSession?.snapshot.status
  return status === 'preparing' || status === 'running' || status === 'stopping'
}

function createWorkspaceControlHost(): WorkspaceControlHost {
  return {
    tabs: () =>
      workspace.tabs.map((tab): ControlTabInfo => ({
        id: tab.id,
        kind: tab.kind,
        title: tab.title,
        dirty: tab.dirty,
        named: tab.named && !!tab.file,
        ready: tab.mounted,
        ai: tab.agentMount?.available === true,
        saveFormats: tab.saveFormats?.map((format) => format.id) ?? [],
        ...(tab.saveFormats ? { format: currentTabFormat(tab)?.id } : {}),
        ...(tab.playing || tab.playback ? { playback: playbackOf(tab) } : {}),
      })),
    playback: (tabId, command) => controlPlayback(tabOf(tabId), command),
    saveAsReopens: (tabId, format) => saveAsReopens(tabOf(tabId), format),
    activeTab: () => (workspace.active === 'home' ? undefined : workspace.active),
    activate,
    async close(tabId, discard) {
      await closeTab(tabOf(tabId), { discard })
      return !findTab(tabId)
    },
    async create({ kind: newKind, template, width, height, name, activate }) {
      // Home's Video card is `movie` (shell-registry.ts)
      const kind = newKind === 'video' ? 'movie' : newKind
      const title = name === undefined ? undefined : newDocumentTitle(kind, name)
      if (name !== undefined && title === undefined)
        throw new ControlError(
          'invalid',
          `Another editor opens ${name}; give the extension of a file this kind opens, or none.`,
        )
      // named as a rename of the tab names it (docs/spec/shell.md, Header › Tabs › Names)
      const named = async (tab: Tab) => {
        if (title !== undefined) await renameTab(tab, title)
        return tab.id
      }
      if (template !== undefined) {
        const { templateLibrary } = await import('@gladoffice/templates')
        const meta = templateLibrary.index.find(
          (meta) => meta.id === template && !hiddenCategory(meta.category),
        )
        if (!meta)
          throw new ControlError(
            'invalid',
            'There is no template with this id; see templates_search.',
          )
        return named(createTemplateTab(meta, activate))
      }
      const category = homeCategories.find((entry) => entry.id === kind)!
      // as Home's cards and design sizes name a new blank (docs/spec/shell.md, Create)
      let blank: DesignBlank | undefined = category.blank && {
        ...category.blank,
        name: t(`untitled_${category.id}`),
      }
      if (width !== undefined && height !== undefined)
        blank = { ...blank, width, height, name: t(`untitled_${category.id}`) }
      return named(createTab(category.kind, undefined, undefined, activate, undefined, blank))
    },
    async open(recentId, show, editor) {
      const file = await platform.files.get(recentId, { ask: true, agent: true })
      if (!file) return undefined
      const kind = openWith(file.name, editor)
      // the file's tab is reused whatever the kind; switching it reopens the tab, which the
      // user does from its File menu
      const openElsewhere = (tab: { kind: EditorKind }) =>
        new ControlError(
          'invalid',
          `${file.name} is open in ${tab.kind}; its tab's File › Open with switches it.`,
        )
      const open = kind && workspace.tabs.find((tab) => !tab.closed && tab.file?.id === file.id)
      if (open && open.kind !== kind) throw openElsewhere(open)
      const tab = await openFile(file, { background: !show, ...(kind ? { kind } : {}) })
      if (!tab) throw new ControlError('invalid', 'This file could not be opened.')
      // a concurrent open of this file in another editor made the tab while this one waited
      if (kind && tab.kind !== kind) throw openElsewhere(tab)
      void refreshRecent()
      return tab.id
    },
    async started(tabId, signal) {
      return poll(() => {
        const tab = findTab(tabId)
        if (!tab || tab.closed) return { failure: 'The tab was closed.' }
        if (typeof tab.failure === 'string') return { failure: tab.failure }
        if (tab.failure === true) return { failure: t('editorLoadFailed') }
        return tab.mounted ? { failure: undefined } : undefined
      }, signal).then(({ failure }) => failure)
    },
    async recent() {
      await refreshRecent()
      // Home's list may still be growing after an update; the whole one fails over a stored
      // file the browser cannot read
      const files = await platform.files.recent().catch(() => recent.files)
      return files.map((file) => {
        const tab = workspace.tabs.find((entry) => entry.file?.id === file.id)
        return {
          id: file.id,
          name: file.name,
          kind: recentKind(file).kind ?? null,
          modified: file.lastModified,
          size: file.size,
          starred: recent.starred.includes(file.id),
          ...(tab ? { tabId: tab.id } : {}),
        }
      })
    },
    async musicLibrary(request) {
      const [{ queryLibrary }, files] = await Promise.all([
        import('@gladoffice/music-library'),
        musicLibraryFiles(),
      ])
      const found = await queryLibrary(files, currentLang(), request)
      return { total: found.total, pieces: found.pieces as unknown as Json[] }
    },
    async openMusicPiece(id, show, lang = currentLang()) {
      const files = await musicLibraryFiles()
      const piece = (await files.find(id))?.piece
      if (!piece)
        throw new ControlError(
          'invalid',
          'There is no piece with this id; see music_library_search.',
        )
      const tab = createTab(
        'music',
        libraryPieceFile(piece.name, await files.piece(id, lang)),
        undefined,
        show,
      )
      // as a template: the first save asks where
      tab.seedFromFile()
      return tab.id
    },
    async templates(query, limit) {
      const [{ templateLibrary: library }, { searchCatalog, loadCatalog, localized }] =
        await Promise.all([
          import('@gladoffice/templates'),
          import('@gladoffice/artboard/template-search'),
        ])
      // without the categories of a part whose switch is off (architecture.md, Feature switches)
      const templateLibrary = shownLibrary(library)
      // Home's template search (names, descriptions, tags and categories in every
      // language); without a query, the catalog's own order
      const ids = query
        ? (await searchCatalog(templateLibrary, query, currentLang())).slice(0, limit)
        : templateLibrary.index.slice(0, limit).map((meta) => meta.id)
      const categories = [
        ...new Set(
          ids.map((id) => templateLibrary.index.find((meta) => meta.id === id)?.category ?? ''),
        ),
      ].filter(Boolean)
      const metas = new Map(
        (await loadCatalog(templateLibrary, categories)).map((meta) => [meta.id, meta]),
      )
      return ids.flatMap((id) => {
        const meta = metas.get(id)
        if (!meta) return []
        const shown = localized(meta, currentLang())
        return [
          {
            id,
            name: shown.name,
            ...(shown.description ? { description: shown.description } : {}),
            tags: shown.tags,
            category: meta.category,
            width: meta.width,
            height: meta.height,
            pages: meta.pageCount ?? 1,
          },
        ]
      })
    },
    async versionHistory(tabId, versionId, signal) {
      const tab = tabOf(tabId)
      if (!savesFile(tab.kind))
        throw new ControlError('unsupported', 'Version history is available in document editors.')
      const [{ versionStore }, { canRestore, restoreVersion }] = await Promise.all([
        import('../versions/store'),
        import('../versions/actions'),
      ])
      const entries = tab.file ? await versionStore().list(tab.file.id) : []
      if (versionId === undefined)
        return {
          versions: entries.map((entry) => ({
            id: entry.id,
            name: entry.name,
            savedAt: entry.savedAt,
            size: entry.size,
            canRestore: canRestore(tab, entry),
          })),
        }
      const entry = entries.find((candidate) => candidate.id === versionId)
      if (!entry || tab.file?.id !== entry.fileId)
        throw new ControlError(
          'stale',
          "List this document's versions and choose a current version id.",
        )
      if (!canRestore(tab, entry))
        throw new ControlError('invalid', "Choose a version in the document's current format.")
      const next = await restoreVersion(tab, entry, signal)
      return next ? { restored: true, tabId: next.id } : { restored: false }
    },
    async save(tabId, { saveAs, format, signal }) {
      const tab = tabOf(tabId)
      if (tab.saveRunning) throw new ControlError('busy', 'This tab is saving already.')
      // every save here is an AI's: the editor asks nothing (agent-rpc.md)
      let failure: unknown
      const saved = await saveTab(tab, saveAs, {
        agent: true,
        onError: (error) => (failure = error),
        ...(format ? { format } : {}),
        ...(signal ? { signal } : {}),
      })
      // the person decides about another program's changes (shell.md, A file changed on disk)
      if (isChangedOnDisk(failure)) throw new ControlError('stale', failure.message)
      // nor does an AI send to the user's cloud storage (cloud-storage.md, 2)
      if (failure instanceof PlatformError && failure.params.cloud)
        throw new ControlError('invalid', failure.message)
      // the Info fields the sound file could not hold, named (One save rule)
      const dropped = tab.infoDropped?.length ? { infoDropped: tab.infoDropped } : {}
      // a copy is named itself; the tab stays on its own file
      const written = tab.savedCopy ?? { name: tab.title, method: tab.saveMethod }
      return saved
        ? {
            saved,
            name: written.name,
            ...(written.method ? { method: written.method } : {}),
            ...dropped,
          }
        : { saved }
    },
    capture: (tabId, format) => captureTab(tabOf(tabId), format, true),
    async fontsReplaced(tabId, format) {
      const fonts = await replacedFontsOf(tabOf(tabId), format)
      return fonts.length ? { fontsReplaced: fonts } : {}
    },
    revision: (tabId) => tabOf(tabId).editRev,
    async outsideEditsSeen() {
      if (!platform.gitFolder) return undefined
      return (await import('../git-folder/shell')).outsideEditsSeen()
    },
    async markSaved(tabId, file, revision, path, seen) {
      const tab = tabOf(tabId)
      if (tab.saveRunning) throw new ControlError('busy', 'This tab is saving already.')
      const mark = async () => {
        await markTabSaved(tab, file, revision, path)
      }
      // the agent wrote the file itself: a git folder there keeps it as a version, and a close
      // after the tab shows Saved waits for it (git-folder.md)
      if (path !== undefined && platform.gitFolder)
        await import('../git-folder/shell').then((git) =>
          git.commitOutsideSave(tab, path, file, mark, seen),
        )
      else await mark()
      return { dirty: tab.dirty }
    },
    async openBytes({ name, bytes, path }, show, editor) {
      const mimeType = mimeTypeForName(name)
      // an outside agent gets no hex dump: only a file an editor or viewer reads
      const kind = (await routeFile({ name, mimeType, bytes }))?.kind
      if (!kind || kind === 'hex')
        throw new ControlError('unsupported', 'GladOffice cannot open this type of file.')
      const chosen = openWith(name, editor)
      const file = await platform.files.fromFile(new File([bytes], name, { type: mimeType }))
      const tab = await openFile(file, { background: !show, ...(chosen ? { kind: chosen } : {}) })
      if (!tab) throw new ControlError('invalid', 'This file could not be opened.')
      // bytes carry no identity: the tab is new, and its first outside save replaces this copy
      if (tab.file?.id === file.id)
        tab.outside = { fileId: file.id, path: path ?? tab.outside?.path }
      void refreshRecent()
      return tab.id
    },
    exportFile: (file, signal) => exportFromEditor(file, signal),
    editor(tabId) {
      const tab = findTab(tabId)
      return tab?.mounted ? tab.agentMount?.control : undefined
    },
    surface(tabId, signal) {
      return poll(() => {
        const tab = tabOf(tabId)
        const mount = tab.agentMount
        if (typeof tab.failure === 'string' || mount?.available === false)
          return { surface: undefined }
        return mount?.available ? { surface: mount.surface } : undefined
      }, signal).then(({ surface }) => surface)
    },
    conversing(tabId) {
      const tab = findTab(tabId)
      return !!tab && conversing(tab)
    },
    // an outside agent's edit is its own version in a git folder (docs/spec/git-folder.md)
    outsideEdit(tabId, tool) {
      const tab = findTab(tabId)
      if (!tab || !platform.gitFolder) return
      void import('../git-folder/shell').then((git) =>
        git.noteOutsideEdit(tab, tool, (edited, message) =>
          saveTab(edited, false, { agent: true, message }),
        ),
      )
    },
    outsideEditEnd(tabId) {
      const tab = findTab(tabId)
      if (!tab || !platform.gitFolder) return
      void import('../git-folder/shell').then((git) => git.endOutsideEdits(tab))
    },
    // the header's and Home's controls (docs/spec/command-search.md, The assistant asks where)
    shellControls: { find: findShellControls, show: showShellControl },
  }
}

export function createShellControl(caller: ControlCaller): WorkspaceControl {
  return createWorkspaceControl(createWorkspaceControlHost(), caller)
}

/**
 * The workspace tools of one tab's dock conversation; without a tab, of the Home conversation:
 * the tools that need no tab (docs/spec/agent-rpc.md, The Home conversation).
 */
export function dockWorkspace(tabId: string | undefined): AgentSessionWorkspace {
  const control = createShellControl(
    tabId === undefined ? { caller: 'home' } : { caller: 'dock', tabId },
  )
  return {
    skill: (isCurrent, reserved, onProgress, confirm) =>
      createControlSkill(
        control,
        isCurrent,
        reserved,
        onProgress,
        confirm,
        // Home asks before it reads or edits any tab it did not make
        tabId ?? null,
        tabId === undefined ? undefined : workspace.tabs.find((tab) => tab.id === tabId)?.kind,
      ),
    endRun: () => control.endRuns(),
  }
}
