// SPDX-License-Identifier: Apache-2.0
// The open tabs, Home's recent list and AI state; switching tabs and the session record.
import {
  type AgentLaunchRequest,
  type DesignBlank,
  type EditorKind,
  type ImportSummary,
  type OfficeFile,
  type SaveFormat,
  platform,
} from '@gladoffice/platform'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { RecentSort } from '../../recent-order'
import { RecoveryQueue } from '../../recovery'
import type { ShellToEditor } from '../../protocol'
import type { WorkspaceAgentMount } from '../../workspace-agent'
import { downloadCaption } from './tabs'
import { dropAgentLaunch } from './editor'
import { messageForError } from '../error-message'
import { notify } from '../notices.svelte'
import { refreshRecent } from './recent'
import { t } from '../../i18n/runtime.svelte'
import { ui } from '../ui.svelte'

export interface SessionTab {
  id: string
  kind: EditorKind
  fileId: string
  title: string
  dirty: boolean
  /** the user named the tab (`Tab.renamed`) */
  renamed?: boolean
}
export interface SavedSession {
  tabs: SessionTab[]
  active: string
}

let tabsOpened = 0

/** how long a save runs before the editor shows "Saving…" too */
const SAVING_STATUS_DELAY = 1000

export class Tab {
  /** the order tabs were opened in, which the editor panels keep (moveTab) */
  readonly seq = ++tabsOpened
  title = $state('')
  /** Raw: a proxy could not be posted to an editor frame. */
  file = $state.raw<OfficeFile | undefined>()
  dirty = $state(false)
  mounted = $state(false)
  /** The editor shows its own opening progress, which the loading screen must not cover. */
  openingProgress = $state(false)
  /**
   * The share (0 to 1) of the editor's code downloaded, once the download has run for
   * 300 ms (docs/spec/shell.md, Opening); undefined otherwise.
   */
  download = $state<number | undefined>()
  /** Settles when the code the editor opens with is in the browser, or failed to come. */
  downloaded: Promise<void> = Promise.resolve()
  #saving = $state(false)
  #savingTimer: ReturnType<typeof setTimeout> | undefined
  #savingShown = false
  /**
   * A save is capturing or writing the file: the tab shows a busy ring, and past 1 s the
   * editor its "Saving…" status until it ends (docs/spec/shell.md, Saving shows on the
   * tab). While the user chooses (`saveOpen`) it is false.
   */
  get saving(): boolean {
    return this.#saving
  }
  set saving(value: boolean) {
    if (value === this.#saving) return
    this.#saving = value
    clearTimeout(this.#savingTimer)
    if (value)
      this.#savingTimer = setTimeout(() => {
        this.#savingShown = true
        this.send({ type: 'saving', status: t('statusSaving') })
      }, SAVING_STATUS_DELAY)
    else if (this.#savingShown) {
      this.#savingShown = false
      this.send({ type: 'saving' })
    }
  }
  /**
   * A save waits for the user: the Save-as-type dialog, the "ready to save" prompt or the
   * file picker is open. It blocks another save as `saving` does, but shows no ring.
   */
  saveOpen = $state(false)
  /** A save is running, in either phase: no second save, close or capture meanwhile. */
  get saveRunning(): boolean {
    return this.saving || this.saveOpen
  }
  saveMethod = $state<'file-system' | 'download' | undefined>()
  /**
   * Set when the editor could not start; the panel offers a retry. `true`: it did not
   * load in time (the panel says so in the current language); otherwise the reason.
   */
  failure = $state<string | true | undefined>()
  /** the stack of the error behind `failure`, for Copy error details (docs/spec/quality.md) */
  failureStack?: string | undefined
  /** the failure is a known browser limit: no Try again or bug report (shell.md, Opening) */
  failureLimit = $state(false)
  /** Mount identity is never saved or restored with a tab. */
  agentSessionId = crypto.randomUUID()
  agentSession = $state<AgentSession | undefined>()
  agentLaunch = $state<AgentLaunchRequest | undefined>()
  agentMount?: WorkspaceAgentMount
  generation = 0
  /** the `generation` the last recovery copy holds: the 15 s capture skips a tab still at it */
  copiedGeneration = -1
  closed = false
  closing = false
  recovery = new RecoveryQueue()
  recoveryFile?: OfficeFile
  frame?: HTMLIFrameElement
  channel?: MessagePort
  autosaveTimer?: number
  loadingTimer?: number
  lastAutosaveError?: string
  /** A new PDF made from these files (Home's PDF card took a drop); never recent files. */
  sources?: OfficeFile[]
  /** A new document starts from this template (editors with a template library). */
  template?: string
  /** the language its preview chose (docs/spec/shell.md, Home › Templates › Preview language) */
  templateLang?: string
  /**
   * The tab shows a real file's name: opened from disk or saved at least once.
   * Until then the shell's localized "Untitled …" wins over names editors invent.
   */
  named = false
  /**
   * The user named the tab (docs/spec/shell.md, Header › Tabs › Names): its title is the
   * document's name from now on, editors' title reports leave it, and saves use it.
   */
  renamed = false
  /**
   * The real path an outside tool gave with `file_open` or `document_mark_saved`
   * (bridge only): kept only to answer `open_check` (docs/spec/agent-connector.md).
   */
  agentPath?: string
  /**
   * The document came from a file (opened, dropped, restored or an AI output), not
   * created here: its dock warns once that a file's text can carry instructions.
   */
  fromFile = false
  /** the canvas of a new blank design (Home's Website & App card) */
  blank?: DesignBlank
  /**
   * The kind of document a design or Slides tab holds, for its tile: from the blank or
   * the file at first, then as the editor reports it (`EditorContext.onDocKind`).
   */
  docKind = $state<DesignBlank['kind']>()
  /** the document makes sound in the page: the tab shows a speaker (docs/spec/shell.md, Playing) */
  playing = $state(false)
  /**
   * what closing would stop: a long action the editor reports (`EditorContext.onBusy`);
   * closing asks first (docs/spec/shell.md, Long actions)
   */
  busy = $state<string | null>(null)
  /** name, time and size of the file as opened: a second pick of it is this tab */
  /** what the opened file was, to find it again when it is picked a second time */
  openedAs?: { name: string; lastModified: number; size: number; digest: Promise<string> }
  /** the file as opened, before an editor converted it (a CSV Sheets keeps as a workbook) */
  source?: OfficeFile
  /** Slides: what opening a .pptx found, shown above the editor */
  importSummary = $state<ImportSummary | undefined>()
  /** the next save asks where, even for an opened file (a rebuilt .pptx) */
  saveAsFirst = false
  /**
   * The tab was reopened on the file its editor just wrote, where the user picked it (a
   * cross-format Save As): an import report does not make its next save ask where.
   */
  reopenedOnSave = false
  /** the formats Save As offers, when the editor writes more than its own */
  saveFormats?: SaveFormat[]
  /**
   * A linked tab (docs/spec/shell.md, Linked tabs): its Save writes back into the part
   * `linkId` of the host tab's document. In memory only, never in the session.
   */
  link = $state<{ hostId: string; linkId: string; label: string }>()
  /**
   * The recent-file copy of what an outside AI tool opened or saved in this tab
   * (`markTabSaved`): its next save replaces it, so the recent list keeps one.
   */
  outsideFileId?: string

  constructor(
    readonly id: string,
    readonly kind: EditorKind,
    title: string,
    file: OfficeFile | undefined,
    dirty: boolean,
  ) {
    this.title = title
    this.file = file
    this.dirty = dirty
  }

  /** The save state shown in the tab tooltip. */
  get status(): string {
    if (!this.mounted)
      return this.download === undefined ? t('statusOpening') : downloadCaption(this)
    if (this.saving) return t('statusSaving')
    if (this.dirty) return t('statusUnsaved')
    if (this.saveMethod === 'download') return t('statusDownloaded')
    if (this.saveMethod === 'file-system') return t('statusSaved')
    return t('statusClean')
  }

  send(message: ShellToEditor): void {
    this.channel?.postMessage(message)
  }
}

export const workspace = $state<{ tabs: Tab[]; active: string }>({ tabs: [], active: 'home' })
export const recent = $state<{
  files: OfficeFile[]
  loaded: boolean
  unavailable: boolean
  /** ids of starred files, which stay on top and survive Clear history */
  starred: string[]
  sort: RecentSort
}>({
  files: [],
  loaded: false,
  unavailable: false,
  starred: [],
  sort: 'date',
})
/** Whether an AI provider is configured; editors hide all AI until it is. */
/** AI is configured; `pictures`: its model reads pictures (docs/spec/ai.md, Pictures). */
export const ai = $state({ available: false, pictures: true })

export const requests = new Map<
  string,
  {
    tabId: string
    resolve: (file: OfficeFile) => void
    reject: (reason: Error) => void
    timer: number
    background: boolean
  }
>()
/** read by `restoreSession`, which yields to a navigation made meanwhile */
export let navigationVersion = 0
export let restoreFinished = false
let sessionTimer: number | undefined

/** `restoreSession` is done: the session is saved from now on. */
export function finishRestore(): void {
  restoreFinished = true
}

/** Linked tabs' shell part, loaded when an editor first opens one (shell.md, Linked tabs). */
export const linkedTabs = () => import('../linked-tabs.svelte')

export const findTab = (id: string) => workspace.tabs.find((tab) => tab.id === id)
export const activeTab = () => findTab(workspace.active)
export const hasUnsavedWork = () => workspace.tabs.some((tab) => tab.dirty)

/**
 * Move a tab to another place in the strip (docs/spec/shell.md, Tabs › Reordering). Only
 * the strip and the session follow; the panels keep `panelOrder`, so no editor reloads.
 */
export function moveTab(tab: Tab, index: number): void {
  const from = workspace.tabs.indexOf(tab)
  const to = Math.max(0, Math.min(index, workspace.tabs.length - 1))
  if (from < 0 || from === to) return
  const tabs = [...workspace.tabs]
  tabs.splice(from, 1)
  tabs.splice(to, 0, tab)
  workspace.tabs = tabs
  scheduleSession()
}

/** The editor panels, in the order their tabs were opened: moving a frame reloads it. */
export const panelOrder = (): Tab[] => [...workspace.tabs].sort((a, b) => a.seq - b.seq)

export function broadcast(message: ShellToEditor): void {
  for (const tab of workspace.tabs) tab.send(message)
}

export function activate(id: string, updateRoute = true): void {
  // A hash navigation already changed the address, but still takes priority over recovery.
  navigationVersion += 1
  if (id !== 'home' && !findTab(id)) id = 'home'
  // the Other viewers page shows only over Home and only from its own address
  if (id !== 'home' || updateRoute) ui.viewers = false
  if (workspace.active !== id) {
    const previous = activeTab()
    if (previous) dropAgentLaunch(previous)
    void previous?.agentMount?.deactivate()
  }
  workspace.active = id
  const tab = findTab(id)
  tab?.send({ type: 'focus' })
  if (id === 'home') void refreshRecent()
  if (updateRoute && location.hash !== `#/${id}`) history.pushState(null, '', `#/${id}`)
  scheduleSession()
}

export function saveSession(): Promise<void> {
  clearTimeout(sessionTimer)
  const session: SavedSession = {
    tabs: workspace.tabs
      .filter((tab) => tab.file)
      .map((tab) => ({
        id: tab.id,
        kind: tab.kind,
        fileId: tab.file!.id,
        title: tab.title,
        dirty: tab.dirty,
        ...(tab.renamed ? { renamed: true } : {}),
      })),
    active: workspace.active,
  }
  return platform.settings
    .set('shell.session', session)
    .catch((error) =>
      notify(() => t('rememberTabsFailed', { error: messageForError(error) }), true),
    )
}

export function scheduleSession(): void {
  if (!restoreFinished) return
  clearTimeout(sessionTimer)
  sessionTimer = window.setTimeout(() => void saveSession(), 250)
}
