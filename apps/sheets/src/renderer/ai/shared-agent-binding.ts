// SPDX-License-Identifier: Apache-2.0
import type { AgentHostPort, AgentSurface, EditorContext, Reply } from '@gladoffice/platform'
import type { HostedAgentSurface } from '@gladoffice/platform/agent-surface'
import type { DocumentEdits } from '@gladoffice/platform/document-edits'
import { openingWait } from '@gladoffice/platform/lazy-agent-surface'
import type { FrozenSelection } from './tools'

export interface SheetsAgentBinding {
  readonly sessionId: string
  readonly edits: DocumentEdits
  /** The shell's agent host: launches and run attachment reads. */
  readonly host?: AgentHostPort
  /** Opens an unsaved AI output (create_document) in a new tab. */
  readonly openNew?: EditorContext['openNew']
  readonly surface: AgentSurface
  register(load: (() => Promise<HostedAgentSurface<FrozenSelection>>) | null): void
  /** The first open ended, with a workbook or without one: requests wait until then. */
  opened(workbook: boolean): void
  /** EditorHandle.releaseAgentSelection: drop a capture the shell no longer holds. */
  releaseSelection(selectionId: string): void
  /** EditorHandle.navigateAgentLink: follow a citation through the registered App handler. */
  navigate(href: string): void
  setNavigator(navigate: ((href: string) => void) | null): void
  /**
   * Trusted controller hook for an explicit user action: compose, a trusted preset
   * (`send-preset`) or a typed instruction (`send`, Ask AI). Never both.
   */
  launch(options?: {
    selection?: FrozenSelection | null
    presetId?: string
    instruction?: string
  }): Promise<boolean>
  dispose(): void
}
/** Stable mount handle while React starts/stops the real workbook controller. */
export function createSheetsAgentBinding(
  sessionId: string,
  edits: DocumentEdits,
  host?: AgentHostPort,
  openNew?: EditorContext['openNew'],
): SheetsAgentBinding {
  let controller: HostedAgentSurface<FrozenSelection> | null = null
  let loader: (() => Promise<HostedAgentSurface<FrozenSelection>>) | null = null
  let loading: Promise<HostedAgentSurface<FrozenSelection> | null> | null = null
  let navigator: ((href: string) => void) | null = null
  let disposed = false
  /** null while the first open runs: the grid then holds a placeholder, never the file's cells */
  let open: boolean | null = null
  const opening = openingWait()
  const unavailable = <T>(): Reply<T> => ({
    ok: false,
    code: disposed ? 'disposed' : 'stale',
    message: disposed
      ? 'The workbook editor is closed'
      : open === null
        ? 'The workbook is still opening'
        : 'The workbook is not open',
  })
  const getController = (): Promise<HostedAgentSurface<FrozenSelection> | null> => {
    if (disposed || !loader) return Promise.resolve(null)
    if (controller) return Promise.resolve(controller)
    if (!loading) {
      const current = loader
      loading = current()
        .then((surface) => {
          if (disposed || loader !== current) {
            surface.dispose()
            return null
          }
          controller = surface
          return surface
        })
        .catch((error: unknown) => {
          loading = null
          throw error
        })
    }
    return loading
  }
  const forward = async <T>(
    action: (surface: HostedAgentSurface<FrozenSelection>) => Promise<Reply<T>>,
  ): Promise<Reply<T>> => {
    try {
      const surface = await getController()
      return surface ? action(surface) : unavailable()
    } catch (error: unknown) {
      return {
        ok: false,
        code: 'unsupported',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }
  const forwardOpen: typeof forward = async (action) => {
    if (open === null && !disposed) await opening.wait()
    return open ? forward(action) : unavailable()
  }
  return {
    sessionId,
    edits,
    ...(host ? { host } : {}),
    ...(openNew ? { openNew } : {}),
    surface: {
      inspect: (request) => forwardOpen((surface) => surface.inspect(request)),
      beginRun: (request) => forwardOpen((surface) => surface.beginRun(request)),
      execute: (request) => forward((surface) => surface.execute(request)),
      endRun: (request) => forward((surface) => surface.endRun(request)),
      undoRun: (request) => forward((surface) => surface.undoRun(request)),
      assess: (request) =>
        forward(
          (surface) =>
            surface.assess?.(request) ??
            Promise.resolve({
              ok: false as const,
              code: 'unsupported' as const,
              message: 'The editor cannot assess calls.',
            }),
        ),
      verifyResponse: (request) =>
        forward(
          (surface) =>
            surface.verifyResponse?.(request) ?? Promise.resolve({ ok: true, value: null }),
        ),
    },
    register(next) {
      controller?.dispose()
      controller = null
      loading = null
      loader = disposed ? null : next
    },
    opened(workbook) {
      open = workbook
      opening.release()
    },
    releaseSelection(selectionId) {
      if (!disposed) controller?.releaseSelection(selectionId)
    },
    navigate(href) {
      if (disposed || typeof href !== 'string') return
      try {
        navigator?.(href)
      } catch {
        /* The App reports its own Go To errors. */
      }
    },
    setNavigator(next) {
      navigator = disposed ? null : next
    },
    async launch(options = {}) {
      if (!host || disposed) return false
      const instruction = options.instruction?.trim()
      if (instruction !== undefined && (!instruction || options.presetId)) return false
      const surface = await getController()
      if (!surface || disposed) return false
      // Nothing selected: the action applies to the sheet.
      const selectionId = surface.captureSelection(options.selection)
      host.requestAgent({
        sessionId,
        requestId: crypto.randomUUID(),
        ...(selectionId ? { selectionId } : {}),
        ...(options.presetId ? { presetId: options.presetId } : {}),
        ...(instruction ? { instruction } : {}),
        intent: options.presetId ? 'send-preset' : instruction ? 'send' : 'compose',
      })
      return true
    },
    dispose() {
      disposed = true
      opening.release()
      navigator = null
      loader = null
      controller?.dispose()
      controller = null
    },
  }
}
