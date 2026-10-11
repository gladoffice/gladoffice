// SPDX-License-Identifier: Apache-2.0
import type {
  AgentHostPort,
  AgentSurface,
  EditorContext,
  OfficeFile,
  Reply,
} from '@gladoffice/platform'
import type { HostedAgentSurface } from '@gladoffice/platform/agent-surface'
import type { FrozenSelection } from './tools'

export interface SheetsAgentBinding {
  readonly sessionId: string
  /** The shell's agent host: launches and run attachment reads. */
  readonly host?: AgentHostPort
  /** Opens an unsaved AI output (create_document) in a new tab. */
  readonly openNew?: EditorContext['openNew']
  readonly surface: AgentSurface
  register(surface: HostedAgentSurface<FrozenSelection> | null): void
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
  }): boolean
  dispose(): void
}
/** Stable mount handle while React starts/stops the real workbook controller. */
export function createSheetsAgentBinding(
  sessionId: string,
  host?: AgentHostPort,
  openNew?: EditorContext['openNew'],
): SheetsAgentBinding {
  let controller: HostedAgentSurface<FrozenSelection> | null = null
  let navigator: ((href: string) => void) | null = null
  let disposed = false
  const unavailable = <T>(): Reply<T> => ({
    ok: false,
    code: disposed ? 'disposed' : 'stale',
    message: disposed ? 'The workbook editor is closed' : 'The workbook is still opening',
  })
  const forward = <T>(
    action: (surface: HostedAgentSurface<FrozenSelection>) => Promise<Reply<T>>,
  ): Promise<Reply<T>> =>
    !disposed && controller ? action(controller) : Promise.resolve(unavailable())
  return {
    sessionId,
    ...(host ? { host } : {}),
    ...(openNew ? { openNew } : {}),
    surface: {
      inspect: (request) => forward((surface) => surface.inspect(request)),
      beginRun: (request) => forward((surface) => surface.beginRun(request)),
      execute: (request) => forward((surface) => surface.execute(request)),
      endRun: (request) => forward((surface) => surface.endRun(request)),
      undoRun: (request) => forward((surface) => surface.undoRun(request)),
      verifyResponse: (request) =>
        forward(
          (surface) =>
            surface.verifyResponse?.(request) ?? Promise.resolve({ ok: true, value: null }),
        ),
    },
    register(next) {
      if (controller === next) return
      controller?.dispose()
      controller = disposed ? null : next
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
    launch(options = {}) {
      if (!host || !controller || disposed) return false
      const instruction = options.instruction?.trim()
      if (instruction !== undefined && (!instruction || options.presetId)) return false
      // Nothing selected: the action applies to the sheet.
      const selectionId = controller.captureSelection(options.selection)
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
      navigator = null
      controller?.dispose()
      controller = null
    },
  }
}
