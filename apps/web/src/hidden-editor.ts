// SPDX-License-Identifier: Apache-2.0
/**
 * A file open in its own editor or viewer, out of sight, talking only to its caller
 * (docs/spec/conversions.md 10.3; shell.md, Office files to PDF). An island kind runs in
 * an `editor.html` frame, a page kind in a container in this page; either is laid out at
 * 1280 × 900, transparent, inert and behind everything, initialized like a tab (light
 * theme, the UI language, no AI, a new agent session id) but with no tab, recent file,
 * recovery copy or notice. Used by `convertOfficeToPdf` and the Batch convert runner.
 */
import { createAgentRpcClient } from '@gladoffice/platform/agent-rpc'
import { endSheetsEngines, pageSheetsEngines } from '@gladoffice/platform/native-sheets-engines'
import { isProtectedPackage } from '@gladoffice/platform/protected-package'
import { quietPlatform } from '@gladoffice/platform/quiet-platform'
import { openErrorText } from '@gladoffice/ui/open-errors'
import type {
  AgentProgress,
  EditorCapture,
  EditorContext,
  EditorHandle,
  EditorKind,
  EditorSaveOptions,
  OfficeFile,
  Reply,
  SaveFormat,
} from '@gladoffice/platform'
import type { ExportSettings } from '@gladoffice/platform/export-settings'
import type { Lang } from '@gladoffice/i18n'
import { editorControlFor } from './agent-endpoint'
import { captureEditor } from './capture-editor'
import { editorPageUrl } from './editor-page-url'
import type { EditorToShell, ShellToEditor } from './protocol'

interface EditorModule {
  mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>
}

interface HiddenOptions {
  /** the interface language of the editor */
  lang: Lang
  /** aborting rejects what is running with an `AbortError` and disposes the editor */
  signal?: AbortSignal
  /** a page kind's editor module (page-editors.ts); without it the kind runs in a frame */
  pageEditor?: () => Promise<EditorModule>
  /** how long the editor may take to load and open the file (default 3 minutes) */
  mountTimeoutMs?: number
  /** how long a save or an export may go without progress (default 2 minutes) */
  idleMs?: number
  /** how long to keep asking an editor that says it is not ready or busy (default 2 minutes) */
  waitMs?: number
  /** the pause before asking again (default 500 ms) */
  retryMs?: number
}

/**
 * Why the hidden editor gave up: `timeout` (too slow), `unsupported` (it does not export
 * that) or `failed` (the editor's own message, maybe empty).
 */
export class HiddenEditorError extends Error {
  constructor(
    readonly reason: 'timeout' | 'unsupported' | 'failed',
    message = '',
  ) {
    super(message)
    this.name = 'HiddenEditorError'
  }
}

export interface HiddenEditor {
  /** Save As `format` as an AI would: the editor asks nothing (agent-rpc.md) */
  save(format: string, settings?: EditorSaveOptions['settings']): Promise<EditorCapture>
  /** the workspace control's export; `settings` are a dialog export's options (10.7) */
  exportAs(
    format: string,
    onProgress?: (done: number, total?: number) => void,
    settings?: ExportSettings,
  ): Promise<EditorCapture>
  saveFormats(): SaveFormat[]
  exportFormats(): Promise<SaveFormat[]>
  /** what the editor would have shown: a page kind's alerts */
  readonly notes: string[]
  /** releases the editor; settles once its frame or container is gone; safe to call twice */
  dispose(): Promise<void>
}

/**
 * Laid out like a window (editors draw only what they lay out and see), transparent,
 * behind everything, never hit by the pointer and never focusable.
 */
const HIDDEN_STYLE =
  'position:fixed;left:0;top:0;width:1280px;height:900px;border:0;opacity:0;pointer-events:none;z-index:-1;overflow:hidden'

const aborted = () => new DOMException('The conversion was cancelled.', 'AbortError')
const timeout = () => new HiddenEditorError('timeout')
const failed = (message: string) => new HiddenEditorError('failed', message)
const sleep = (ms: number) => new Promise((wait) => setTimeout(wait, ms))

function hide(element: HTMLElement): void {
  element.setAttribute('aria-hidden', 'true')
  element.setAttribute('inert', '')
  element.tabIndex = -1
  element.style.cssText = HIDDEN_STYLE
}

/** Added without taking the focus from whoever holds it. */
function append(element: HTMLElement): void {
  const focused = document.activeElement
  document.body.append(element)
  if (document.activeElement !== focused && focused instanceof HTMLElement) focused.focus()
}

/**
 * What both hosts provide once mounted; the shared part below adds the waiting, timeouts
 * and abort, and each host's `release` disposes the editor and removes it.
 */
interface Connection {
  /** one save attempt: `notReady` asks again */
  save(
    options: EditorSaveOptions,
    progress: () => void,
  ): Promise<{ file: EditorCapture } | { notReady: true }>
  exportAs(
    format: string,
    onProgress: (progress: AgentProgress) => void,
    settings?: ExportSettings,
  ): Promise<Reply<unknown>>
  exportFormats(): Promise<Reply<unknown>>
  saveFormats(): SaveFormat[]
}

export async function openHidden(
  file: OfficeFile,
  kind: EditorKind,
  options: HiddenOptions,
): Promise<HiddenEditor> {
  const { signal } = options
  if (signal?.aborted) throw aborted()
  // nobody sees a password prompt here
  if (isProtectedPackage(file)) {
    const { openUnasked } = await import('@gladoffice/docs-core/docx-crypto')
    const opened = await openUnasked(file)
    if (!opened) throw failed(await openErrorText(options.lang, 'needsPassword'))
    file = opened
    if (signal?.aborted) throw aborted()
  }
  const notes: string[] = []
  // every running step rejects at once on abort or dispose
  const running = new Set<(error: unknown) => void>()
  let disposed = false
  let release: () => Promise<void> = async () => {}
  let removed: Promise<void> | undefined
  const dispose = () => {
    if (removed) return removed
    disposed = true
    signal?.removeEventListener('abort', onAbort)
    for (const reject of [...running]) reject(aborted())
    removed = release()
    return removed
  }
  const onAbort = () => void dispose()
  signal?.addEventListener('abort', onAbort, { once: true })

  /** `work` until it settles, the abort, or `ms` without `alive()` being called */
  const guarded = <T>(
    ms: number,
    work: (alive: () => void) => Promise<T>,
    onTimeout: () => unknown = timeout,
  ) =>
    new Promise<T>((resolve, reject) => {
      if (disposed) return reject(aborted())
      let timer: ReturnType<typeof setTimeout> | undefined
      const settle = (done: () => void) => {
        clearTimeout(timer)
        if (!running.delete(fail)) return
        done()
      }
      const fail = (error: unknown) => settle(() => reject(error))
      const alive = () => {
        clearTimeout(timer)
        timer = setTimeout(() => fail(onTimeout()), ms)
      }
      running.add(fail)
      alive()
      work(alive).then(
        (value) => settle(() => resolve(value)),
        (error: unknown) => fail(error),
      )
    })

  const idleMs = options.idleMs ?? 120_000
  const retryMs = options.retryMs ?? 500
  let live: Connection
  try {
    const opened = options.pageEditor
      ? mountPage(file, options, options.pageEditor, notes)
      : mountIsland(file, kind, options)
    release = opened.release
    live = await guarded(options.mountTimeoutMs ?? 180_000, () => opened.mounted)
  } catch (error) {
    void dispose()
    throw error
  }
  const waiting = async <T>(attempt: () => Promise<T | undefined>): Promise<T> => {
    const deadline = Date.now() + (options.waitMs ?? 120_000)
    for (;;) {
      const done = await attempt()
      if (done !== undefined) return done
      if (Date.now() >= deadline) throw timeout()
      await sleep(retryMs)
      if (disposed) throw aborted()
    }
  }
  return {
    notes,
    saveFormats: () => live.saveFormats(),
    async exportFormats() {
      const reply = await guarded(idleMs, () => live.exportFormats())
      return reply.ok ? (reply.value as SaveFormat[]) : []
    },
    save: (format, settings) =>
      waiting(async () => {
        const outcome = await guarded(idleMs, (alive) =>
          live.save({ format, agent: true, ...(settings ? { settings } : {}) }, alive),
        )
        return 'file' in outcome ? outcome.file : undefined
      }),
    exportAs: (format, onProgress, settings) =>
      waiting(async () => {
        const reply = await guarded(idleMs, (alive) =>
          live.exportAs(
            format,
            (progress) => {
              alive()
              if (progress.done !== undefined || progress.total !== undefined)
                onProgress?.(progress.done ?? 0, progress.total)
            },
            // no user has chosen a sheet here (conversions.md, Which sheets)
            kind === 'sheets' && format === 'pdf' ? { workbook: true, ...settings } : settings,
          ),
        )
        if (reply.ok) return reply.value as EditorCapture
        // still opening, or another export of its own running: ask again
        if (reply.code === 'stale' || reply.code === 'busy') return undefined
        throw reply.code === 'timeout'
          ? timeout()
          : new HiddenEditorError(
              reply.code === 'unsupported' ? 'unsupported' : 'failed',
              reply.message,
            )
      }),
    dispose,
  }
}

/** An island kind in an `editor.html` frame, over its own channel. */
function mountIsland(
  file: OfficeFile,
  kind: EditorKind,
  options: HiddenOptions,
): { mounted: Promise<Connection>; release(): Promise<void> } {
  const sessionId = crypto.randomUUID()
  const channel = new MessageChannel()
  const port = channel.port1
  // a save or export without progress for this long is the caller's timeout, not the client's
  const idleMs = options.idleMs ?? 120_000
  const rpc = createAgentRpcClient({
    sessionId,
    send: (message) => port.postMessage(message),
    timeoutMs: idleMs,
  })
  const frame = document.createElement('iframe')
  hide(frame)
  let formats: SaveFormat[] = []
  const saves = new Map<
    string,
    { progress(): void; done(outcome: { file: EditorCapture } | { notReady: true } | Error): void }
  >()
  let onMounted: (connection: Connection) => void = () => {}
  let onFailed: (error: Error) => void = () => {}
  const mounted = new Promise<Connection>((resolve, reject) => {
    onMounted = resolve
    onFailed = reject
  })
  const connection: Connection = {
    save: (saveOptions, progress) =>
      new Promise((resolve, reject) => {
        const requestId = crypto.randomUUID()
        saves.set(requestId, {
          progress,
          done: (outcome) => (outcome instanceof Error ? reject(outcome) : resolve(outcome)),
        })
        port.postMessage({
          type: 'serialize',
          requestId,
          ...(saveOptions.format ? { format: saveOptions.format } : {}),
          agent: true,
          ...(saveOptions.settings ? { settings: saveOptions.settings } : {}),
        } satisfies ShellToEditor)
      }),
    exportAs: (format, onProgress, settings) =>
      rpc.control.exportAs({ format, ...(settings ? { settings } : {}) }, { onProgress }),
    exportFormats: () => rpc.control.exportFormats({}),
    saveFormats: () => formats,
  }
  // Only what the caller needs is read; a tab's messages (title, dirty, export,
  // new-document, dropped files…) have no tab to reach.
  let isMounted = false
  port.onmessage = ({ data }: MessageEvent<EditorToShell>) => {
    if (rpc.receive(data)) return
    if (data?.type === 'save-formats') formats = data.formats
    else if (data?.type === 'mounted' && !isMounted) {
      isMounted = true
      onMounted(connection)
    } else if (data?.type === 'capture-progress') saves.get(data.requestId)?.progress()
    else if (data?.type === 'serialized' || (data?.type === 'failed' && data.requestId)) {
      const save = saves.get(data.requestId!)
      if (!save) return
      saves.delete(data.requestId!)
      if (data.type === 'serialized') save.done({ file: data.file })
      else if (data.notReady) save.done({ notReady: true })
      else if (data.cancelled) save.done(aborted())
      else save.done(failed(data.message))
    } else if (data?.type === 'failed') onFailed(failed(data.message))
  }
  // the native spreadsheet engines the frame starts, ended with it (native-compute.md, Sheets)
  let engines: Set<string> | undefined
  function onReady(event: MessageEvent<EditorToShell>) {
    if (
      event.origin !== location.origin ||
      event.source !== frame.contentWindow ||
      event.data?.type !== 'ready'
    )
      return
    window.removeEventListener('message', onReady)
    engines = pageSheetsEngines(frame.contentWindow!)
    frame.contentWindow!.postMessage(
      {
        type: 'initialize',
        kind,
        file: { ...file, bytes: file.bytes.slice() },
        // the result is the same whatever the user's theme
        theme: 'light',
        lang: options.lang,
        ai: false,
        conversion: true,
        agentSessionId: sessionId,
      } satisfies ShellToEditor,
      location.origin,
      [channel.port2],
    )
  }
  window.addEventListener('message', onReady)
  frame.src = editorPageUrl()
  append(frame)
  return {
    mounted,
    release() {
      window.removeEventListener('message', onReady)
      rpc.dispose()
      port.onmessage = null
      for (const save of saves.values()) save.done(aborted())
      saves.clear()
      try {
        port.postMessage({ type: 'dispose' } satisfies ShellToEditor)
      } catch {
        /* The frame is going anyway. */
      }
      // the editor gets a moment to release itself before its frame goes
      return new Promise((done) =>
        setTimeout(() => {
          port.close()
          frame.remove()
          // the editor's own dispose may not have reached them in its moment
          if (engines?.size) void endSheetsEngines(engines)
          done()
        }, 50),
      )
    },
  }
}

/** A page kind mounted in a hidden container in this page. */
function mountPage(
  file: OfficeFile,
  options: HiddenOptions,
  load: () => Promise<EditorModule>,
  notes: string[],
): { mounted: Promise<Connection>; release(): Promise<void> } {
  const container = document.createElement('div')
  container.className = 'hidden-editor'
  hide(container)
  append(container)
  let handle: EditorHandle | undefined
  let released = false
  let openFailure: string | undefined
  const control = editorControlFor(() => handle)
  const mounted = (async (): Promise<Connection> => {
    const { mountEditor } = await load().catch((error: unknown) => {
      throw failed(error instanceof Error ? error.message : String(error))
    })
    if (released) throw aborted()
    let failedWith: (error: Error) => void = () => {}
    const openFailed = new Promise<never>((_, reject) => (failedWith = reject))
    openFailed.catch(() => {})
    const opened = await Promise.race([
      openFailed,
      mountEditor(container, {
        agentSessionId: crypto.randomUUID(),
        file: { ...file, bytes: file.bytes.slice() },
        platform: quietPlatform(notes, { storedSettings: true }),
        lang: options.lang,
        onDirty() {},
        onTitle() {},
        onOpenFailed(message) {
          openFailure = message
          failedWith(failed(message))
        },
        exportFile: async () => false,
      }).catch((error: unknown) => {
        throw failed(error instanceof Error ? error.message : String(error))
      }),
    ])
    handle = opened
    if (released) {
      opened.dispose()
      throw aborted()
    }
    if (openFailure !== undefined) throw failed(openFailure)
    // the result is the same whatever the user's theme
    opened.setTheme?.('light')
    return {
      async save(saveOptions, progress) {
        if (openFailure !== undefined) throw failed(openFailure)
        return { file: await captureEditor(opened, saveOptions, progress) }
      },
      exportAs: (format, onProgress, settings) => {
        if (openFailure !== undefined) return Promise.reject(failed(openFailure))
        return control.exportAs({ format, ...(settings ? { settings } : {}) }, { onProgress })
      },
      exportFormats: () => control.exportFormats({}),
      saveFormats: () => opened.saveFormats?.() ?? [],
    }
  })()
  return {
    mounted,
    async release() {
      released = true
      try {
        handle?.dispose()
      } catch {
        /* The container goes anyway. */
      }
      container.remove()
    },
  }
}
