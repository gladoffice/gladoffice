// SPDX-License-Identifier: Apache-2.0
import type { EditorKind, OfficeFile, SaveResult } from '@gladoffice/platform'

export type ShellToEditor =
  | { type: 'initialize'; kind: EditorKind; file?: OfficeFile; theme: string }
  | { type: 'serialize'; requestId: string; background?: boolean }
  | { type: 'saved'; file: OfficeFile; result?: SaveResult; clean: boolean }
  | { type: 'focus' }
  | { type: 'theme'; theme: string }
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
  | { type: 'new-document'; kind: EditorKind }
  | { type: 'command'; command: 'save' | 'save-as' | 'open' | 'home' }

export function setTheme(theme: string): void {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
}
