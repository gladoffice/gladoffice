// SPDX-License-Identifier: Apache-2.0
import type {
  AgentAccess,
  AgentHostPort,
  AgentSurface,
  EditorOutputReservation,
  Reply,
  RunState,
} from '@gladoffice/platform'
import type { FrozenSelection } from './tools'
import type { SheetsAgentSurface } from './shared-agent'

export interface SheetsAgentBinding {
  readonly sessionId: string
  /** Shell output host for unsaved new documents, when the shell provides one. */
  readonly outputHost?: AgentHostPort
  readonly surface: AgentSurface
  register(surface: SheetsAgentSurface | null): void
  /** EditorHandle.reserveAgentOutput: released on controller change and disposal. */
  reserveOutput(): Reply<EditorOutputReservation>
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
): SheetsAgentBinding {
  let controller: SheetsAgentSurface | null = null
  let navigator: ((href: string) => void) | null = null
  let disposed = false
  let access: AgentAccess = { generation: 0, available: false }
  const outputLocks = new Set<EditorOutputReservation>()
  const releaseOutputs = () => {
    for (const lock of [...outputLocks]) lock.release()
  }
  const unavailable = <T>(): Reply<T> => ({
    ok: false,
    code: disposed ? 'disposed' : 'stale',
    message: disposed ? 'The workbook editor is closed' : 'The workbook is still opening',
  })
  const forward = <T>(
    action: (surface: SheetsAgentSurface) => Promise<Reply<T>>,
  ): Promise<Reply<T>> =>
    !disposed && controller ? action(controller) : Promise.resolve(unavailable())
  return {
    sessionId,
    ...(host ? { outputHost: host } : {}),
    surface: {
      inspect: (request) => forward((surface) => surface.inspect(request)),
      async setAccess(next): Promise<Reply<RunState[]>> {
        if (disposed) return unavailable()
        if (
          !Number.isSafeInteger(next.generation) ||
          next.generation < 0 ||
          typeof next.available !== 'boolean'
        )
          return { ok: false, code: 'invalid', message: 'Invalid provider access generation' }
        if (
          next.generation < access.generation ||
          (next.generation === access.generation && next.available !== access.available)
        )
          return { ok: false, code: 'stale', message: 'The provider update is stale' }
        access = { ...next }
        return controller ? controller.setAccess(access) : { ok: true, value: [] }
      },
      beginRun: (request) => forward((surface) => surface.beginRun(request)),
      execute: (request) => forward((surface) => surface.execute(request)),
      endRun: (request) => forward((surface) => surface.endRun(request)),
      queryRun: (request) => forward((surface) => surface.queryRun(request)),
      undo: (request) => forward((surface) => surface.undo(request)),
      reconcileUndo: (request) =>
        forward(
          (surface) =>
            surface.reconcileUndo?.(request) ??
            Promise.resolve({
              ok: false,
              code: 'unsupported',
              message: 'Undo reconciliation is unavailable',
            }),
        ),
      verifyResponse: (request) =>
        forward(
          (surface) =>
            surface.verifyResponse?.(request) ?? Promise.resolve({ ok: true, value: null }),
        ),
    },
    register(next) {
      if (controller === next) return
      releaseOutputs()
      controller?.dispose()
      controller = disposed ? null : next
      if (controller) void controller.setAccess(access)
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
    reserveOutput() {
      if (disposed || !controller) return unavailable()
      const reserved = controller.reserveOutput?.() ?? {
        ok: false,
        code: 'unsupported',
        message: 'Output reservations are unavailable',
      }
      if (!reserved.ok) return reserved
      const lock: EditorOutputReservation = {
        release() {
          outputLocks.delete(lock)
          reserved.value.release()
        },
      }
      outputLocks.add(lock)
      return { ok: true, value: lock }
    },
    launch(options = {}) {
      if (!host || !controller || disposed) return false
      const instruction = options.instruction?.trim()
      if (instruction !== undefined && (!instruction || options.presetId)) return false
      // 'invalid' means nothing is selected: the action applies to the sheet.
      const selection = controller.captureSelection(options.selection)
      if (!selection.ok && selection.code !== 'invalid') return false
      host.requestAgent({
        sessionId,
        requestId: crypto.randomUUID(),
        ...(selection.ok ? { selectionId: selection.value.selectionId } : {}),
        ...(options.presetId ? { presetId: options.presetId } : {}),
        ...(instruction ? { instruction } : {}),
        intent: options.presetId ? 'send-preset' : instruction ? 'send' : 'compose',
      })
      return true
    },
    dispose() {
      disposed = true
      navigator = null
      releaseOutputs()
      controller?.dispose()
      controller = null
    },
  }
}
