// SPDX-License-Identifier: Apache-2.0
/**
 * Word, Excel or PowerPoint to PDF for an island editor (`EditorContext.convertToPdf`;
 * docs/spec/shell.md, Office files to PDF). The file opens in its own editor in a frame
 * inside the asking frame, laid out at a real size but out of sight, and that editor's
 * PDF export comes back. The nested editor talks only to this module, never to the shell,
 * so it makes no tab, recent file or recovery copy. Loaded on first use.
 */
import { createAgentRpcClient, type EditorKind, type OfficeFile } from '@gladoffice/platform'
import type { Lang } from '@gladoffice/i18n'
import { fileKind } from './file-kind'
import { setLanguage, t } from './i18n/runtime.svelte'
import type { EditorToShell, ShellToEditor } from './protocol'

interface ConvertToPdfOptions {
  signal?: AbortSignal
  onProgress?(done: number, total: number): void
}

interface ConvertToPdfSetup {
  /** the interface language: the nested editor's and the error messages' */
  lang: Lang
  /** how long the editor may take to load and open the file (default 3 minutes) */
  mountTimeoutMs?: number
  /** how long to keep asking an editor that says it is not ready or busy (default 2 minutes) */
  exportWaitMs?: number
  /** the pause before asking again (default 500 ms) */
  retryMs?: number
}

const OFFICE_KINDS: readonly EditorKind[] = ['docs', 'sheets', 'slides']
/**
 * Laid out like a window (editors draw only what they lay out and see), transparent,
 * behind the asking editor, never hit by the pointer and never focusable.
 */
const FRAME_STYLE =
  'position:fixed;left:0;top:0;width:1280px;height:900px;border:0;opacity:0;pointer-events:none;z-index:-1'

const aborted = () => new DOMException('The conversion was cancelled.', 'AbortError')
const pdfName = (name: string) => `${name.replace(/\.[^./\\]*$/, '') || name}.pdf`
/** A PDF's bytes: the editor's reply is checked, not trusted. */
const isPdf = (bytes: unknown): bytes is Uint8Array =>
  Object.prototype.toString.call(bytes) === '[object Uint8Array]' &&
  (bytes as Uint8Array).length > 4 &&
  String.fromCharCode(...(bytes as Uint8Array).subarray(0, 5)) === '%PDF-'

export async function convertOfficeToPdf(
  file: OfficeFile,
  options: ConvertToPdfOptions = {},
  setup: ConvertToPdfSetup,
): Promise<OfficeFile> {
  const { signal } = options
  if (signal?.aborted) throw aborted()
  await setLanguage(setup.lang)
  const kind = fileKind(file.name, file.mimeType)
  if (!kind || !OFFICE_KINDS.includes(kind))
    throw new Error(t('convertToPdfUnsupported', { name: file.name }))
  if (signal?.aborted) throw aborted()
  const failed = (error: string) =>
    new Error(t('convertToPdfFailed', { name: file.name, error: error || t('editorLoadFailed') }))

  const sessionId = crypto.randomUUID()
  const channel = new MessageChannel()
  const port = channel.port1
  const rpc = createAgentRpcClient({
    sessionId,
    send: (message) => port.postMessage(message),
  })
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('inert', '')
  frame.tabIndex = -1
  frame.style.cssText = FRAME_STYLE

  return new Promise<OfficeFile>((resolve, reject) => {
    let settled = false
    // the editor has this long to load and open the file
    const mountTimer = setTimeout(
      () => finish({ error: new Error(t('convertToPdfTimeout', { name: file.name })) }),
      setup.mountTimeoutMs ?? 180_000,
    )
    const finish = (outcome: { error: unknown } | { file: OfficeFile }) => {
      if (settled) return
      settled = true
      clearTimeout(mountTimer)
      window.removeEventListener('message', onReady)
      signal?.removeEventListener('abort', onAbort)
      rpc.dispose()
      port.onmessage = null
      try {
        port.postMessage({ type: 'dispose' } satisfies ShellToEditor)
      } catch {
        /* The frame is going anyway. */
      }
      // the editor gets a moment to release itself before its frame goes
      setTimeout(() => {
        port.close()
        frame.remove()
      }, 50)
      if ('file' in outcome) resolve(outcome.file)
      else reject(outcome.error)
    }
    const onAbort = () => finish({ error: aborted() })
    signal?.addEventListener('abort', onAbort, { once: true })

    const exportPdf = async () => {
      const deadline = Date.now() + (setup.exportWaitMs ?? 120_000)
      for (;;) {
        const reply = await rpc.control.exportAs(
          { format: 'pdf' },
          {
            onProgress: (progress) => {
              if (progress.total !== undefined)
                options.onProgress?.(progress.done ?? 0, progress.total)
            },
          },
        )
        if (settled) return
        if (reply.ok) {
          const bytes = (reply.value as Partial<OfficeFile> | undefined)?.bytes
          if (!isPdf(bytes)) return finish({ error: failed('') })
          return finish({
            file: {
              id: crypto.randomUUID(),
              name: pdfName(file.name),
              bytes,
              mimeType: 'application/pdf',
              lastModified: Date.now(),
            },
          })
        }
        // still opening, or another export of its own running: ask again
        const waiting = reply.code === 'stale' || reply.code === 'busy'
        if (!waiting || Date.now() >= deadline)
          return finish({
            error:
              reply.code === 'timeout' || waiting
                ? new Error(t('convertToPdfTimeout', { name: file.name }))
                : failed(reply.message),
          })
        await new Promise((wait) => setTimeout(wait, setup.retryMs ?? 500))
        if (settled) return
      }
    }

    // Only what the export needs is read; a tab's messages (title, dirty, export,
    // new-document, dropped files…) have no tab to reach.
    let mounted = false
    port.onmessage = ({ data }: MessageEvent<EditorToShell>) => {
      if (settled || rpc.receive(data)) return
      if (data?.type === 'mounted' && !mounted) {
        mounted = true
        clearTimeout(mountTimer)
        void exportPdf().catch((error: unknown) =>
          finish({ error: failed(error instanceof Error ? error.message : String(error)) }),
        )
      } else if (data?.type === 'failed' && !data.requestId) finish({ error: failed(data.message) })
    }

    function onReady(event: MessageEvent<EditorToShell>) {
      if (
        event.origin !== location.origin ||
        event.source !== frame.contentWindow ||
        event.data?.type !== 'ready'
      )
        return
      window.removeEventListener('message', onReady)
      frame.contentWindow!.postMessage(
        {
          type: 'initialize',
          kind: kind!,
          file: { ...file, bytes: file.bytes.slice() },
          // the export is the same whatever the user's theme
          theme: 'light',
          lang: setup.lang,
          ai: false,
          agentSessionId: sessionId,
        } satisfies ShellToEditor,
        location.origin,
        [channel.port2],
      )
    }
    window.addEventListener('message', onReady)
    frame.src = new URL('editor.html', document.baseURI).href
    // a frame added while the asking editor holds the focus never takes it
    const focused = document.activeElement
    document.body.append(frame)
    if (document.activeElement === frame && focused instanceof HTMLElement) focused.focus()
  })
}
