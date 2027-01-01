// SPDX-License-Identifier: Apache-2.0
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
import type { Lang } from '@gladoffice/i18n'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import type { CapturedTexts } from '../web/workbook-texts'
import { runChromeCommand, type RibbonContext } from './commands'
import { translator, type Translate } from './i18n'
import { EMPTY_SNAPSHOT, type ChromeActions, type ChromeDialog, type ChromeSnapshot } from './types'

const noop = () => null

/** Actions before the controller connects: the frame is inert while opening anyway. */
const IDLE_ACTIONS = new Proxy({} as ChromeActions, { get: () => noop })

/**
 * The chrome's state: the language, the controller's latest snapshot, and what
 * the chrome owns itself (the open dialog, the ribbon's colour tools). One
 * instance per mounted editor.
 */
export class SheetsChrome {
  lang = $state<Lang>('en')
  aiAvailable = $state(false)
  readonly printLayout = lazyPart(() => import('../renderer/print-settings'))
  /** Replaced wholesale on every publish; nothing mutates it in place. */
  snapshot = $state.raw<ChromeSnapshot>(EMPTY_SNAPSHOT)
  dialog = $state.raw<ChromeDialog | null>(null)
  /** The ribbon's font, fill and border colours (Excel keeps them per session). */
  colors = $state({ font: '#C00000', fill: '#FFF2CC', border: '#000000' })
  readonly t: Translate = $derived(translator(this.lang))
  readonly context: RibbonContext = $derived({
    lang: this.lang,
    aiAvailable: this.aiAvailable,
    s: this.snapshot,
    t: this.t,
    colors: this.colors,
    formulaNames: () => {
      // Names scoped to another sheet resolve to #NAME? there; only workbook-scoped
      // and active-sheet names are usable in a formula.
      const data = this.actions.definedNames()
      return data.names
        .filter((entry) => entry.scopeSheetId === null || entry.scopeSheetId === data.activeSheetId)
        .map((entry) => entry.name)
    },
  })
  /** Set by the controller on every render, so each call reaches its latest closures. */
  actions: ChromeActions = IDLE_ACTIONS
  /** The shell's question with its go-on button. */
  confirm: (message: string, goOn: string) => Promise<boolean> = async () => false
  /** a GladOffice app hosts Sheets, not a browser tab (its keys differ: keyboard.ts) */
  readonly inApp: boolean
  /** the workbook as it is now, for a translation of its texts (web/workbook-texts.ts) */
  captureTexts?: () => Promise<CapturedTexts>
  /** the workbook's Document properties › Info, the bridge's (docs/spec/document-info.md) */
  docInfo?: {
    /** the Info chosen in this session, else the workbook's as opened */
    read(): Promise<DocInfo>
    /** store a changed Info: the workbook is unsaved (not an undo step) */
    choose(info: DocInfo): void
  }

  constructor(lang: Lang, inApp = false) {
    this.lang = lang
    this.inApp = inApp
  }

  publish(snapshot: ChromeSnapshot): void {
    this.snapshot = snapshot
  }

  openDialog(dialog: ChromeDialog): void {
    this.dialog = dialog
  }

  closeDialog = (): void => {
    if (this.dialog?.kind === 'delimited-save') this.dialog.resolve('cancel')
    this.dialog = null
  }

  /**
   * The one dispatcher behind the ribbon, its menus and the keyboard: commands
   * the chrome owns open dialogs; every other goes to the controller.
   */
  run = (command: string | null): void => {
    if (command && !runChromeCommand(command, this)) this.actions.command(command)
  }
}
