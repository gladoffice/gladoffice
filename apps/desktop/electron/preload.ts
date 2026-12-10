// SPDX-License-Identifier: Apache-2.0
// The page's one way to the main process (docs/spec/desktop-electron.md, Preload): functions
// only, so no ipcRenderer, event or Node object ever reaches the page.
import { type IpcRendererEvent, contextBridge, ipcRenderer, webUtils } from 'electron'

const COMPUTE_PORT = 'gladoffice:compute-port'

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
    // contextBridge turns a MessagePort into an empty object, so the port reaches the page as
    // a window message (desktop-electron.md, The compute process)
    async computePort(request: string): Promise<void> {
      const port = await new Promise<MessagePort>((resolve, reject) => {
        const handler = (event: IpcRendererEvent, answer: { request: string; error?: string }) => {
          if (answer.request !== request) return
          ipcRenderer.off(COMPUTE_PORT, handler)
          if (event.ports[0]) resolve(event.ports[0])
          else reject(new Error(answer.error ?? 'No compute port.'))
        }
        ipcRenderer.on(COMPUTE_PORT, handler)
        ipcRenderer.send(COMPUTE_PORT, request)
      })
      window.postMessage({ gladofficeComputePort: request }, location.origin, [port])
    },
  }),
)
