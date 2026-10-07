// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import {
  commonApi,
  createSession,
  failure,
  fromBase64,
  noEvent,
  requestShellSave,
  signal,
} from './shared'

/** The existing renderers' read-source RPC is serialization-only, unlike their save RPC. */
export function createTextBridge(context: EditorContext, kind: 'markdown' | 'html') {
  const mime = kind === 'html' ? 'text/html' : 'text/markdown'
  const session = createSession(context, kind === 'html' ? 'html' : 'md', mime)
  const common = commonApi(context)
  const read = signal()
  const initial = context.file
    ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(context.file.bytes)
    : kind === 'html'
      ? '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>Untitled</title>\n</head>\n<body>\n  <h1>Start writing</h1>\n  <p>Your HTML document.</p>\n</body>\n</html>\n'
      : ''
  let reply: ((value: { text: string } | { error: string }) => void) | undefined
  let disposed = false
  let sequence = Promise.resolve()
  let preview = ''
  let previewVersion: number | undefined
  const api = {
    ...common,
    consumePending: async () => session.path,
    readFile: async (path: string) => {
      if (path !== session.path) throw new Error('This document does not have access to that file')
      return initial
    },
    save: async (request: { mode: 'save' | 'saveAs' }) => {
      requestShellSave(request.mode === 'saveAs')
      return { ok: true as const, canceled: true as const }
    },
    setDirty: context.onDirty,
    onSaveRequest: noEvent,
    sendSaveRequestAck: () => {},
    onReadTextRequest: read.subscribe,
    sendReadTextResult: (result: { text: string } | { error: string }) => reply?.(result),
    onCloseSaveRequest: noEvent,
    sendCloseSaveResult: () => {},
    onFileRenamed: noEvent,
    setProvisionalTitle: context.onTitle,
    async pickImage() {
      const data = await common.pickImageData()
      return data ? `data:${data.mime};base64,${data.base64}` : null
    },
    saveImage: async (data: { base64: string; ext: string }) => {
      const type = (
        {
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          gif: 'image/gif',
          png: 'image/png',
          webp: 'image/webp',
        } as Record<string, string>
      )[data.ext]
      if (!type) throw new Error('Unsupported image format')
      return `data:${type};base64,${data.base64}`
    },
    async readImage(src: string) {
      if (!/^(data:image\/|blob:)/i.test(src))
        throw new Error(
          'Remote and sibling-folder images are blocked. Reinsert the image from your device to embed it locally.',
        )
      return common.fetchImage(src)
    },
    onExportRequest: noEvent,
    onPrintRequest: noEvent,
    async exportDocx(request: { base64?: string; suggestedName: string }) {
      if (!request.base64) return failure('Native HTML-to-Word layout conversion')
      const file = await context.platform.files.save(
        {
          id: crypto.randomUUID(),
          name: request.suggestedName + '.docx',
          bytes: fromBase64(request.base64),
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          lastModified: Date.now(),
        },
        { saveAs: true },
      )
      return { ok: true, path: file.name }
    },
    exportPdf: async () => failure('Automatic PDF export; use Print and choose Save as PDF'),
    prepareImageExport: async () => failure('Native page-image export'),
    writeExportImage: async () => failure('Native page-image export'),
    finishImageExport: async () => failure('Native page-image export'),
    async exportHtml(request: { html: string; suggestedName: string }) {
      const file = await context.platform.files.save(
        {
          id: crypto.randomUUID(),
          name: request.suggestedName + '.html',
          bytes: new TextEncoder().encode(request.html),
          mimeType: 'text/html',
          lastModified: Date.now(),
        },
        { saveAs: true },
      )
      return { ok: true, path: file.name }
    },
    updatePreview: (text: string, version?: number) => {
      preview = text
      previewVersion = version
    },
    getPreviewInfo: async () => ({ url: 'gladoffice-browser-preview' }),
    async setPresentFullScreen(on: boolean) {
      if (on) {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
      } else if (document.fullscreenElement) await document.exitFullscreen()
    },
    presentInNewTab: async () => {
      await context.platform.dialogs.alert(
        'Use Preview or Fullscreen to present this HTML document.',
      )
      return false
    },
    async printHtml(request: { html: string }) {
      const frame = document.createElement('iframe')
      // No allow-scripts: arbitrary authored HTML must never execute in our origin.
      frame.setAttribute('sandbox', 'allow-same-origin allow-modals')
      frame.style.position = 'fixed'
      frame.style.width = '0'
      frame.style.height = '0'
      frame.style.border = '0'
      const { safePreviewHtml } = await import('../../../html/src/web/safe-preview')
      frame.srcdoc = safePreviewHtml(request.html)
      document.body.append(frame)
      await new Promise<void>((resolve) =>
        frame.addEventListener('load', () => resolve(), { once: true }),
      )
      frame.contentWindow?.print()
      setTimeout(() => frame.remove(), 60_000)
      return { ok: true }
    },
  }
  async function readText(): Promise<string> {
    if (disposed) throw new Error('This document is closed')
    return new Promise((resolve, reject) => {
      const done = (result: { text: string } | { error: string }) => {
        clearTimeout(timeout)
        clearInterval(retry)
        reply = undefined
        if ('error' in result) reject(new Error(result.error))
        else resolve(result.text)
      }
      const timeout = setTimeout(
        () => done({ error: 'The editor is still loading. Try saving again when it is ready.' }),
        30_000,
      )
      const retry = setInterval(() => read.emit(), 100)
      reply = done
      read.emit()
    })
  }
  const handle: EditorHandle = {
    save() {
      // Serial RPC responses are intentionally unlabelled upstream, so never overlap them.
      let resolve!: (file: Awaited<ReturnType<EditorHandle['save']>>) => void
      let reject!: (error: unknown) => void
      const promise = new Promise<Awaited<ReturnType<EditorHandle['save']>>>((yes, no) => {
        resolve = yes
        reject = no
      })
      sequence = sequence.then(async () => {
        try {
          resolve(session.makeFile(new TextEncoder().encode(await readText())))
        } catch (error) {
          reject(error)
        }
      })
      return promise
    },
    dispose() {
      disposed = true
      reply?.({ error: 'This document was closed' })
      read.clear()
      session.dispose()
      common.dispose?.()
    },
  }
  return {
    api,
    handle,
    common,
    session,
    getPreview: () => preview,
    getPreviewVersion: () => previewVersion,
  }
}
