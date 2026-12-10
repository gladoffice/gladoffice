// SPDX-License-Identifier: Apache-2.0
// The page's one way to the main process (docs/spec/desktop-electron.md, Preload): functions
// only, so no ipcRenderer, event or Node object ever reaches the page.
import { contextBridge, ipcRenderer, webUtils } from 'electron'

contextBridge.exposeInMainWorld(
  'gladofficeDesktop',
  Object.freeze({
    invoke: (command: string, args?: unknown, body?: Uint8Array): Promise<unknown> =>
      ipcRenderer.invoke('gladoffice:invoke', command, args, body),
    on(event: string, listener: (payload: unknown) => void): () => void {
      const forward = (_: unknown, name: unknown, payload: unknown) => {
        if (name === event) listener(payload)
      }
      ipcRenderer.on('gladoffice:event', forward)
      return () => void ipcRenderer.off('gladoffice:event', forward)
    },
    // a dropped File's path; '' for a File the page built itself
    pathOf: (file: File): string => webUtils.getPathForFile(file),
    computePort: (nonce: string): void => ipcRenderer.send('gladoffice:compute-port', nonce),
  }),
)

// contextBridge cannot pass a MessagePort: it reaches the page as a window message, marked
// with the nonce of the page that asked (docs/spec/desktop-electron.md, How the port arrives)
ipcRenderer.on('gladoffice:compute-port', (event, nonce: unknown) =>
  window.postMessage({ computePort: nonce }, location.origin, [...event.ports]),
)
