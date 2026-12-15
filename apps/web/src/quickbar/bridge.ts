// SPDX-License-Identifier: Apache-2.0
// The quick bar page's way to the desktop app's main process: its own preload
// (apps/desktop/electron/quickbar-preload.ts; docs/spec/desktop-electron.md, The quick bar window).

/** a file given to the bar: the main process keeps its path, the page its name and size */
export interface GivenFile {
  /** its number in the main process, the same for as long as the app runs */
  index: number
  name: string
  size: number
}

export interface QuickBarBridge {
  call(command: string, args?: Record<string, unknown>, body?: Uint8Array): Promise<unknown>
  on(event: string, listener: (payload: unknown) => void): () => void
  /** dropped or pasted files: whether each had a path the main process now holds */
  add(files: File[]): boolean[]
}

export const quickBarBridge = (): QuickBarBridge | undefined =>
  (globalThis as { gladofficeQuickBar?: QuickBarBridge }).gladofficeQuickBar
