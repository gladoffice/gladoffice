// SPDX-License-Identifier: Apache-2.0
import { platform, type EditorHandle, type EditorKind, type EditorContext } from '@gladoffice/platform'
import { messageForError } from './file-kind'
import { setTheme, type EditorToShell, type ShellToEditor } from './protocol'

const loaders = {
  docs: () => import('../../docs/src/web/index'),
  sheets: () => import('../../sheets/src/web/index'),
  slides: () => import('../../slides/src/web/index'),
  pdf: () => import('../../pdf/src/web/index'),
  markdown: () => import('../../markdown/src/web/index'),
  html: () => import('../../html/src/web/index'),
} satisfies Record<
  EditorKind,
  () => Promise<{
    mountEditor: (container: HTMLElement, context: EditorContext) => Promise<EditorHandle>
  }>
>

let handle: EditorHandle | undefined
let port: MessagePort | undefined
let disposed = false
function send(message: EditorToShell): void {
  port?.postMessage(message)
}

// Only the owning frame may establish the dedicated channel. Subsequent payloads
// never use global message events, preventing documents from spoofing tab actions.
window.addEventListener('message', async (event: MessageEvent<ShellToEditor>) => {
  if (event.origin !== location.origin || event.source !== window.parent || port) return
  const message = event.data
  if (message?.type !== 'initialize' || !Object.hasOwn(loaders, message.kind) || !event.ports[0])
    return
  port = event.ports[0]
  setTheme(message.theme)
  port.onmessage = async ({ data }: MessageEvent<ShellToEditor>) => {
    if (data.type === 'serialize') {
      try {
        if (!handle) throw new Error('The editor is still loading. Please try again in a moment.')
        send({ type: 'serialized', requestId: data.requestId, file: await handle.save() })
      } catch (error) {
        send({ type: 'failed', requestId: data.requestId, message: messageForError(error) })
      }
    } else if (data.type === 'saved')
      window.dispatchEvent(
        new CustomEvent('gladoffice-save-complete', {
          detail: { file: data.file, result: data.result, clean: data.clean },
        }),
      )
    else if (data.type === 'theme') setTheme(data.theme)
    else if (data.type === 'focus') handle?.focus?.()
    else if (data.type === 'dispose') {
      disposed = true
      handle?.dispose()
      port?.close()
    }
  }
  try {
    const { mountEditor } = await loaders[message.kind]()
    if (disposed) return
    handle = await mountEditor(document.querySelector<HTMLElement>('#editor-root')!, {
      file: message.file,
      platform,
      onDirty: (dirty: boolean) => send({ type: 'dirty', dirty }),
      onTitle: (title: string) => send({ type: 'title', title }),
    })
    if (disposed) {
      handle?.dispose()
      return
    }
    send({ type: 'mounted' })
  } catch (error) {
    send({ type: 'failed', message: messageForError(error) })
  }
})

// Capture before the upstream renderer shortcuts so a browser save always uses
// the shell's file handle, and never a legacy desktop IPC action.
window.addEventListener(
  'keydown',
  (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return
    const key = event.key.toLowerCase()
    const command =
      key === 's' ? (event.shiftKey ? 'save-as' : 'save') : key === 'o' ? 'open' : undefined
    if (!command) return
    event.preventDefault()
    event.stopImmediatePropagation()
    send({ type: 'command', command })
  },
  { capture: true },
)

window.parent.postMessage({ type: 'ready' } satisfies EditorToShell, location.origin)

window.addEventListener('gladoffice-save-request', (event) => {
  send({
    type: 'command',
    command: (event as CustomEvent<{ saveAs?: boolean }>).detail?.saveAs ? 'save-as' : 'save',
  })
})
window.addEventListener('gladoffice-open-request', () => send({ type: 'command', command: 'open' }))
window.addEventListener('gladoffice-home-request', () => send({ type: 'command', command: 'home' }))
window.addEventListener('gladoffice-new-request', (event) => {
  const kind = (event as CustomEvent<{ kind?: EditorKind }>).detail?.kind
  if (kind && Object.hasOwn(loaders, kind)) send({ type: 'new-document', kind })
})
window.addEventListener(
  'dragover',
  (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
  },
  { capture: true },
)
window.addEventListener(
  'drop',
  (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    send({ type: 'dropped-files', files: [...event.dataTransfer.files] })
  },
  { capture: true },
)
