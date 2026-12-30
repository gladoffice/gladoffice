// SPDX-License-Identifier: Apache-2.0
import type { FontSubstitution, OfficeFile } from '@gladoffice/platform'
import type { DocumentEdits } from '@gladoffice/platform/document-edits'
import type { DocsHost as EditorCapabilities } from '@gladoffice/docs-core/host'
import type { PickImageResult } from '@gladoffice/docs-core/shared/ipc'

export type ComparisonFile = Pick<OfficeFile, 'name' | 'bytes'>
/** A DOCX the editor opens; `path` and `hash` carry the shell file's id. */
export interface DocsOpenFile {
  path: string
  name: string
  hash: string
  bytes: Uint8Array
}
/** A file an editor hands to the shell's export (never a save of the document). */
export type ExportedFile = Pick<OfficeFile, 'name' | 'bytes' | 'mimeType'> & {
  pictureTexts?: string[]
}

/**
 * What the shell gives one Docs editor (`web/mount.ts` builds it). The editor
 * capabilities docs-core reads from a bound editor (`EditorCapabilities`: AI tool
 * services and the image clipboard) are part of it.
 */
export interface DocsHost extends EditorCapabilities {
  /** The DOCX this tab opens; null starts a blank document. */
  readonly initialFile: DocsOpenFile | null
  /** The document is loaded and can be captured; the returned function withdraws that. */
  ready(): () => void
  /**
   * The initial file settled: null once it loaded, else the message why it cannot open.
   * With this callback a failed open stays a failure (the shell's failure panel); without
   * it the editor falls back to a blank document.
   */
  initialOpened?(failure: string | null): void
  /** The document's changes, as the shell and the AI's gate count them (agent-rpc.md, Places). */
  readonly edits: DocumentEdits
  /** Somebody, or nobody, changed the document, outside its opening. */
  changed: DocumentEdits['changed']
  nobody: DocumentEdits['nobody']
  /** The document has unsaved changes or none, for a shell that takes no revision. */
  onDirty(dirty: boolean): void
  onTitle(title: string): void
  /** The opened file's fonts drawn in another face, for the shell's font notice (fonts.md). */
  onFontReport?(fonts: FontSubstitution[]): void
  /** Ask the shell to Save or Save As; the shell then captures the document itself. */
  requestSave(saveAs: boolean): void
  requestOpen(): void
  requestNew(): void
  /** View › New Window: the current document again, in another tab. */
  openCopy(): Promise<void>
  /** A new unsaved document made from this one, in another tab. */
  openNew?(file: ExportedFile): void
  /** An export runs, in words, or ended (null): closing the tab would stop it. */
  onBusy?(message: string | null): void
  /** Hand a finished file to the shell's export; false when the user cancelled. */
  exportFile(file: ExportedFile): Promise<boolean>
  pickComparisonFile(): Promise<ComparisonFile | null>
  pickImage(): Promise<PickImageResult | null>
  saveImageAs(src: string): Promise<{ ok: boolean; path?: string }>
}
