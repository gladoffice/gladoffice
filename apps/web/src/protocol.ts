// SPDX-License-Identifier: Apache-2.0
import type {
  DesignBlank,
  EditorKind,
  ImportSummary,
  OfficeFile,
  SaveResult,
  SlidesMode,
} from '@gladoffice/platform'
import type { Lang } from '@gladoffice/i18n'

export type ShellToEditor =
  | {
      type: 'initialize'
      kind: EditorKind
      file?: OfficeFile
      theme: string
      lang: Lang
      template?: string
      blank?: DesignBlank
      /** Slides: how a .pptx opens (the new Slides or compatibility mode) */
      slidesMode?: SlidesMode
      ai: boolean
    }
  | { type: 'serialize'; requestId: string; background?: boolean }
  | { type: 'saved'; file: OfficeFile; result?: SaveResult; clean: boolean }
  /** the shell's answer to an editor's `export` */
  | {
      type: 'exported'
      requestId: string
      outcome: 'saved' | 'canceled' | 'failed'
      message?: string
    }
  | { type: 'focus' }
  /** Ctrl/⌘+P pressed in the shell: the editor prints (docs/spec/editors.md, Print) */
  | { type: 'print' }
  | { type: 'theme'; theme: string }
  | { type: 'lang'; lang: Lang }
  | { type: 'ai'; available: boolean }
  | { type: 'dispose' }

export type EditorToShell =
  | { type: 'ready' }
  | { type: 'mounted' }
  | { type: 'capture-deferred'; requestId: string }
  | { type: 'capture-ready' }
  | { type: 'dirty'; dirty: boolean }
  | { type: 'title'; title: string }
  | { type: 'serialized'; requestId: string; file: OfficeFile }
  | { type: 'failed'; message: string; requestId?: string }
  | { type: 'dropped-files'; files: File[] }
  /** save an export (a PNG, a zip…) through the shell's platform */
  | { type: 'export'; requestId: string; file: OfficeFile }
  /** a blank document of a kind, or an unsaved one the editor derived (`file`) */
  | { type: 'new-document'; kind: EditorKind; file?: OfficeFile }
  | { type: 'command'; command: 'save' | 'save-as' | 'open' | 'home' | 'palette' }
  /** what opening a .pptx found, and which Slides editor shows it */
  | { type: 'import-report'; summary: ImportSummary }

/** Editor frames hide every AI surface until a provider is configured. */
export function setAiAvailable(available: boolean): void {
  document.documentElement.dataset.gladofficeAi = available ? 'on' : 'off'
}

export function setTheme(theme: string): void {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
}
