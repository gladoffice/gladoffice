// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import type { DocsHost as EditorCapabilities } from '@gladoffice/docs-core/host'
import type {
  PickImageResult,
  ZoteroCommand,
  ZoteroCommandResult,
  ZoteroRendererRequest,
  ZoteroRendererResponse,
} from '@gladoffice/docs-core/shared/ipc'

export type ComparisonFile = Pick<OfficeFile, 'name' | 'bytes'>
/** A DOCX the editor opens; `path` and `hash` carry the shell file's id. */
export interface DocsOpenFile {
  path: string
  name: string
  hash: string
  bytes: Uint8Array
}
export interface DocsSerialization {
  bytes: Uint8Array
  name: string
}
/** A file an editor hands to the shell's export (never a save of the document). */
export type ExportedFile = Pick<OfficeFile, 'name' | 'bytes' | 'mimeType'>

/** Zotero's word-processor integration; only a desktop host can reach Zotero. */
export interface DocsZoteroHost {
  command(command: ZoteroCommand): Promise<ZoteroCommandResult>
  onRequest(handler: (request: ZoteroRendererRequest) => void): () => void
  respond(response: ZoteroRendererResponse): void
}

/**
 * What the shell gives one Docs editor (`web/mount.ts` builds it). The editor
 * capabilities docs-core reads from a bound editor (`EditorCapabilities`: AI tool
 * services and the image clipboard) are part of it.
 */
export interface DocsHost extends EditorCapabilities {
  /** The DOCX this tab opens; null starts a blank document. */
  readonly initialFile: DocsOpenFile | null
  /**
   * The initial file settled: null once it loaded, else the message why it cannot open.
   * With this callback a failed open stays a failure (the shell's failure panel); without
   * it the editor falls back to a blank document.
   */
  initialOpened?(failure: string | null): void
  /** The shell captures the document through this serializer when it saves. */
  register(serializer: () => Promise<DocsSerialization>): () => void
  onDirty(dirty: boolean): void
  onTitle(title: string): void
  /** Ask the shell to Save or Save As; the shell then captures the document itself. */
  requestSave(saveAs: boolean): void
  requestOpen(): void
  requestNew(): void
  /** View › New Window: the current document again, in another tab. */
  openCopy(): Promise<void>
  /** Hand a finished file to the shell's export; false when the user cancelled. */
  exportFile(file: ExportedFile): Promise<boolean>
  pickComparisonFile(): Promise<ComparisonFile | null>
  pickImage(): Promise<PickImageResult | null>
  saveImageAs(src: string): Promise<{ ok: boolean; path?: string }>
  zotero?: DocsZoteroHost
}
