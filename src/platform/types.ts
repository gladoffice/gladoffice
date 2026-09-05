/** Platform abstraction: everything that differs between the web build and the Tauri desktop build. */

export interface OpenedFile {
  name: string;
  bytes: Uint8Array;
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

export interface Platform {
  readonly kind: 'web' | 'tauri';
  isDesktop(): boolean;
  openFiles(opts?: OpenOptions): Promise<OpenedFile[]>;
  /** Write back to the file's own handle/path when possible, else fall back to `saveAs`. */
  save(file: OpenedFile, bytes: Uint8Array): Promise<SaveResult>;
  saveAs(suggestedName: string, bytes: Uint8Array, filters?: FileFilter[]): Promise<SaveResult>;
  /** Resolve a path under `public/` to a fetchable URL. */
  assetUrl(relative: string): string;
  /** Files handed to the app by the OS (file association, CLI). Returns an unsubscribe. */
  onOpenWithFile(cb: (file: OpenedFile) => void): () => void;
  listLocalFonts(): Promise<LocalFontMeta[]>;
  readLocalFont(id: string): Promise<Uint8Array | null>;
  hasLibreOffice(): Promise<boolean>;
  /** `from`/`to` are extensions such as `docx`, `pdf`. */
  convertWithLibreOffice(bytes: Uint8Array, from: string, to: string): Promise<Uint8Array>;
  /** Open a URL in the system browser. */
  openExternal(url: string): Promise<void>;
}

export const PDF_FILTER: FileFilter = { name: 'PDF', extensions: ['pdf'] };
export const IMAGE_FILTER: FileFilter = {
  name: 'Images',
  extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'],
};
