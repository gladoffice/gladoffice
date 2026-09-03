/**
 * The host-integration seam. Everything the editor needs from its shell —
 * picking files, writing them back, naming the window and intercepting a close
 * request — goes through this interface, so the same UI runs in a browser tab
 * and in the Tauri desktop window.
 */

/** A file the user picked. `path` is null when the host cannot address the file again. */
export interface FileHandle { path: string | null; name: string }

/** One entry of a file dialog's type filter, e.g. `{ name: 'SVG', extensions: ['svg'] }`. */
export interface FileFilter { name: string; extensions: string[] }

export interface Platform {
  isDesktop: boolean;
  openFile(opts: { filters: { name: string; extensions: string[] }[] }): Promise<{ handle: FileHandle; text: string } | null>;
  saveFileAs(opts: { suggestedName: string; filters: { name: string; extensions: string[] }[]; text: string }): Promise<FileHandle | null>;
  saveFile(handle: FileHandle, text: string): Promise<boolean>;      // false when handle.path is null (web fallback → saveFileAs)
  /**
   * Asks for a destination path without writing anything, for exports whose
   * bytes are produced outside the webview — the video encoder writes the file
   * itself. Browsers have no addressable paths and always answer null.
   */
  chooseSavePath(opts: { suggestedName: string; filters: FileFilter[] }): Promise<string | null>;
  setWindowTitle(title: string): void;
  onCloseRequested(cb: () => Promise<boolean>): () => void;         // cb returns true to allow close; web: beforeunload
}
