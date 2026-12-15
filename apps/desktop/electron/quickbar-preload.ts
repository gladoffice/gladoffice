// SPDX-License-Identifier: Apache-2.0
// The quick bar page's one way to the main process (docs/spec/desktop-electron.md, The quick
// bar window): its own channel, functions only, and no `gladofficeDesktop`, so neither the bar
// nor an editor converting in it reaches the main window's commands.
import { contextBridge, ipcRenderer, webUtils } from 'electron'

contextBridge.exposeInMainWorld(
  'gladofficeQuickBar',
  Object.freeze({
    async call(command: string, args?: unknown, body?: Uint8Array): Promise<unknown> {
      const answer = (await ipcRenderer.invoke('gladoffice:quickbar', command, args, body)) as
        { ok: unknown } | { error: string }
      if ('error' in answer) throw answer.error
      return answer.ok
    },
    on(event: string, listener: (payload: unknown) => void): () => void {
      const forward = (_: unknown, name: unknown, payload: unknown) => {
        if (name === event) listener(payload)
      }
      ipcRenderer.on('gladoffice:quickbar-event', forward)
      return () => void ipcRenderer.off('gladoffice:quickbar-event', forward)
    },
    // dropped or pasted files: only their paths reach the main process, and a File the page
    // made has none; answers which of them had one
    add(files: File[]): boolean[] {
      // a real array of real Files: nothing the page hands in may name a path itself
      if (!Array.isArray(files) || files.length > 1_000) return []
      const paths: string[] = []
      for (let at = 0; at < files.length; at++) {
        const file: unknown = files[at]
        paths.push(file instanceof File ? webUtils.getPathForFile(file) : '')
      }
      const given = paths.filter(Boolean)
      if (given.length) ipcRenderer.send('gladoffice:quickbar-add', given)
      return paths.map(Boolean)
    },
  }),
)
