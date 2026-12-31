// SPDX-License-Identifier: Apache-2.0
// The page's one way to the main process (docs/spec/desktop-electron.md, Preload): functions
// only, so no ipcRenderer, event or Node object ever reaches the page.
import { type IpcRendererEvent, contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import { isPasteChoice } from './menu-paste'

const COMPUTE_PORT = 'gladoffice:compute-port'

// synchronous, so the main process knows of the click before the menu asks for the clipboard
const onChoice = (event: MouseEvent | KeyboardEvent) => {
  if (isPasteChoice(event)) ipcRenderer.sendSync('gladoffice:menu-paste')
}
const listen = (page: Window) => {
  page.addEventListener('click', onChoice, true)
  page.addEventListener('keydown', onChoice, true)
}
listen(window)
// no preload runs in the editors' own frames; another origin's frame has no contentDocument
const onLoad = ({ target }: Event) => {
  if (target instanceof HTMLIFrameElement && target.contentDocument) listen(target.contentWindow!)
}
document.addEventListener('load', onLoad, true)

contextBridge.exposeInMainWorld(
  'gladofficeDesktop',
  Object.freeze({
    // a refusal rejects with its own text, as Tauri's invoke did (IPC calls, Answers)
    async invoke(command: string, args?: unknown, body?: Uint8Array): Promise<unknown> {
      const answer = (await ipcRenderer.invoke('gladoffice:invoke', command, args, body)) as
        { ok: unknown } | { error: string }
      if ('error' in answer) throw answer.error
      return answer.ok
    },
    on(event: string, listener: (payload: unknown) => void): () => void {
      const forward = (_: unknown, name: unknown, payload: unknown) => {
        if (name === event) listener(payload)
      }
      ipcRenderer.on('gladoffice:event', forward)
      return () => void ipcRenderer.off('gladoffice:event', forward)
    },
    // null for a word the checker accepts, else its suggestions (Spelling in the documents editor)
    spelling: (word: string): string[] | null =>
      word.length <= 100 && webFrame.isWordMisspelled(word)
        ? webFrame.getWordSuggestions(word)
        : null,
    // a dropped File's path, granted first; '' for a File the page built itself
    pathOf(file: File): string {
      const path = webUtils.getPathForFile(file)
      if (path) ipcRenderer.send('gladoffice:dropped', path)
      return path
    },
    // contextBridge turns a MessagePort into an empty object, so the port reaches the page as
    // a window message (desktop-electron.md, The compute process)
    async computePort(request: string): Promise<void> {
      if (typeof request !== 'string') throw new Error('No compute port.')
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
