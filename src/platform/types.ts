/** Platform abstraction: everything that differs between the web build and the Tauri desktop build. */

export interface OpenedFile {
  name: string;
  bytes: Uint8Array;
  recentId?: string;
  /** Web: FileSystemFileHandle when the picker gave us one. */
  handle?: unknown;
  /** Desktop: absolute path. */
  path?: string;
}

export interface SaveResult {
  ok: boolean;
  name?: string;
  path?: string;
  handle?: unknown;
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

export interface LocalFontMeta {
  id: string;
  family: string;
  style: string;
  fullName: string;
  postscriptName: string;
}

export interface RecentFile {
  name: string;
  recentId?: string;
  snapshot?: Uint8Array;
  path?: string;
  handle?: unknown;
  openedAt: number;
}

export interface CloseGuard {
  hasUnsaved(): boolean;
  confirm(): Promise<boolean>;
}

export interface Platform {
  readonly kind: 'web' | 'tauri';
  isDesktop(): boolean;
  openFiles(opts?: OpenOptions): Promise<OpenedFile[]>;
  /** Write back to the file's own handle/path when possible, else fall back to `saveAs`. */
  save(file: OpenedFile, bytes: Uint8Array): Promise<SaveResult>;
  saveAs(suggestedName: string, bytes: Uint8Array, filters?: FileFilter[]): Promise<SaveResult>;
  /** Resolve a path under `public/` to a fetchable URL. */
  assetUrl(relative: string): string;
  /**
   * Intercept closing the app window. `hasUnsaved` is asked synchronously (browsers only
   * allow a generic prompt); `confirm` may show dialogs and resolves false to keep the
   * window open (desktop). Returns an unsubscribe.
   */
  onCloseRequested(guard: CloseGuard): () => void;
  /** Files handed to the app by the OS (file association, CLI). Returns an unsubscribe. */
  onOpenWithFile(cb: (file: OpenedFile) => void): () => void;
  listLocalFonts(): Promise<LocalFontMeta[]>;
  readLocalFont(id: string): Promise<Uint8Array | null>;
  hasLibreOffice(): Promise<boolean>;
  /** `from`/`to` are extensions such as `docx`, `pdf`. */
  convertWithLibreOffice(bytes: Uint8Array, from: string, to: string, options?: import('../engine/convert/office').OfficeConversionOptions): Promise<Uint8Array>;
  /** Open a URL in the system browser. */
  openExternal(url: string): Promise<void>;
  /** Recently opened files (most recent first). */
  recentFiles(): Promise<RecentFile[]>;
  addRecent(file: OpenedFile): Promise<void>;
  removeRecent(entry: RecentFile): Promise<void>;
  clearRecents(): Promise<void>;
  /** Re-open a recent entry; null when the file is gone or access was refused. */
  openRecent(entry: RecentFile): Promise<OpenedFile | null>;
}

export const PDF_FILTER: FileFilter = { name: 'PDF', extensions: ['pdf'] };
export const IMAGE_FILTER: FileFilter = {
  name: 'Images',
  extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'],
};
