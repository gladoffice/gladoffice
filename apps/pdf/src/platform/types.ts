// SPDX-License-Identifier: Apache-2.0
/**
 * What the editor needs from its host. In GladOffice the shell owns the open
 * document, tabs, recent files and saving it; the editor only asks the host
 * for extra input files and hands it derived output files (exports, copies).
 */

export interface OpenedFile {
  name: string;
  bytes: Uint8Array;
}

export interface SaveResult {
  ok: boolean;
  name?: string;
  /** True when the user dismissed the dialog. */
  cancelled?: boolean;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenOptions {
  multiple?: boolean;
  filters?: FileFilter[];
}

export interface Platform {
  openFiles(opts?: OpenOptions): Promise<OpenedFile[]>;
  /** Open generated PDF bytes in a new unsaved tab without replacing the source. */
  openNew?(file: OpenedFile): boolean;
  /** A GladOffice app hosts the editor (`Platform.app`): it gets the keys a browser keeps. */
  inApp?: boolean;
  /** Ask the host for a new blank PDF tab; the host names it and keeps it clean (PDF-030). */
  newDocument?(): boolean;
  /** Save a derived file (export, extracted pages, a converted copy) where the user chooses. */
  saveAs(suggestedName: string, bytes: Uint8Array, filters?: FileFilter[]): Promise<SaveResult>;
  /** Word, Excel or PowerPoint to PDF through the shell (EditorContext.convertToPdf). */
  convertToPdf?(
    file: OpenedFile,
    options?: { signal?: AbortSignal; onProgress?(done: number, total: number): void },
  ): Promise<Uint8Array>;
  /** Open a link from the document in a new browser tab. */
  openExternal(url: string): Promise<void>;
  /**
   * The host's own `fetch` for requests to a server the user named (a timestamp
   * authority); absent, the browser's. The desktop app sends them itself.
   */
  fetch?: typeof fetch;
}

export const PDF_FILTER: FileFilter = { name: 'PDF', extensions: ['pdf'] };
export const IMAGE_FILTER: FileFilter = {
  name: 'Images',
  extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'],
};
