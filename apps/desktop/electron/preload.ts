// SPDX-License-Identifier: Apache-2.0
// The page's one way to the main process (docs/spec/desktop-electron.md, Preload): functions
// only, so no ipcRenderer, event or Node object ever reaches the page.
import { contextBridge, ipcRenderer, webUtils } from 'electron'

contextBridge.exposeInMainWorld(
  'gladofficeDesktop',
  Object.freeze({
    invoke: (command: string, args?: unknown): Promise<unknown> =>
      ipcRenderer.invoke('gladoffice:invoke', command, args),
    on(event: string, listener: (payload: unknown) => void): () => void {
      const forward = (_: unknown, name: unknown, payload: unknown) => {
        if (name === event) listener(payload)
      }
      ipcRenderer.on('gladoffice:event', forward)
      return () => void ipcRenderer.off('gladoffice:event', forward)
    },
    // a dropped File's path; '' for a File the page built itself
    pathOf: (file: File): string => webUtils.getPathForFile(file),
  }),
)
