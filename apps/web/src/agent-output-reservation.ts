// SPDX-License-Identifier: Apache-2.0
import type { EditorOutputReservation, Reply } from '@gladoffice/platform'

export interface AgentOutputReservationRequest {
  type: 'agent-output-reserve' | 'agent-output-release'
  sessionId: string
  requestId: string
  expectedGeneration: number
}
export interface AgentOutputReservationResponse {
  type: 'agent-output-reserved'
  sessionId: string
  requestId: string
  outcome: 'reserved' | 'released' | 'conflict' | 'unsupported' | 'indeterminate'
}
/** The editor capability owns the lock; this boundary owns its exact identity/lifecycle. */
export function createAgentOutputReservation(options: {
  sessionId?: string
  reserve(): Promise<Reply<EditorOutputReservation>> | undefined
  send(message: AgentOutputReservationResponse): void
}) {
  type Entry = {
    expected: number
    released: boolean
    acquiring: boolean
    unknownAcquisition?: boolean
    lock?: EditorOutputReservation
    reply?: AgentOutputReservationResponse
  }
  let generation = 0,
    disposed = false
  const entries = new Map<string, Entry>()
  const release = (entry: Entry) => {
    entry.released = true
    // A tombstone prevents later adoption, but it is not cleanup evidence until
    // the pending capability has settled and its actual lock is released.
    if (entry.acquiring) return undefined
    if (entry.unknownAcquisition) return false
    const lock = entry.lock
    try {
      lock?.release()
      entry.lock = undefined
      return true
    } catch {
      // Retain the exact lock for a later release/disposal retry, but do not
      // strand unrelated participants or reject an already committed undo.
      return false
    }
  }
  const answer = (requestId: string, outcome: AgentOutputReservationResponse['outcome']) => {
    const reply: AgentOutputReservationResponse = {
      type: 'agent-output-reserved',
      sessionId: options.sessionId!,
      requestId,
      outcome,
    }
    try {
      options.send(reply)
    } catch {
      /* The exact reply remains in the ledger. */
    }
    return reply
  }
  return {
    changed() {
      generation++
    },
    dispose() {
      disposed = true
      for (const entry of entries.values()) release(entry)
    },
    receive(value: unknown): boolean {
      if (
        !value ||
        typeof value !== 'object' ||
        !['agent-output-reserve', 'agent-output-release'].includes((value as { type: string }).type)
      )
        return false
      const message = value as AgentOutputReservationRequest
      if (
        !options.sessionId ||
        message.sessionId !== options.sessionId ||
        typeof message.requestId !== 'string' ||
        !message.requestId ||
        message.requestId.length > 256 ||
        !Number.isSafeInteger(message.expectedGeneration) ||
        message.expectedGeneration < 0 ||
        Object.keys(message).some(
          (key) => !['type', 'sessionId', 'requestId', 'expectedGeneration'].includes(key),
        )
      )
        return true
      let entry = entries.get(message.requestId)
      if (entry && entry.expected !== message.expectedGeneration) {
        answer(message.requestId, 'conflict')
        return true
      }
      if (!entry) {
        if (entries.size >= 128) {
          answer(message.requestId, 'conflict')
          return true
        }
        entry = { expected: message.expectedGeneration, released: false, acquiring: false }
        entries.set(message.requestId, entry)
      }
      if (message.type === 'agent-output-release') {
        const released = release(entry)
        if (released !== undefined)
          entry.reply = answer(message.requestId, released ? 'released' : 'indeterminate')
        return true
      }
      if (entry.reply) {
        try {
          options.send(entry.reply)
        } catch {
          /* Preserve the retained reply. */
        }
        return true
      }
      if (entry.released || disposed || entry.expected !== generation) {
        entry.reply = answer(message.requestId, 'conflict')
        return true
      }
      // A pending acquisition has no reply yet; exact repeats share it.
      if (entry.acquiring) return true
      entry.acquiring = true
      const captured = entry
      void (async () => {
        let outcome: AgentOutputReservationResponse['outcome'] = 'unsupported'
        try {
          const pending = options.reserve()
          if (pending) {
            const result = await pending
            captured.acquiring = false
            if (result.ok) {
              captured.lock = result.value
              if (disposed || captured.released || captured.expected !== generation) {
                outcome = captured.released ? 'released' : 'conflict'
                if (!release(captured)) outcome = 'indeterminate'
              } else outcome = 'reserved'
            } else
              outcome = captured.released
                ? 'released'
                : result.code === 'unsupported'
                  ? 'unsupported'
                  : 'conflict'
          } else {
            captured.acquiring = false
            if (captured.released) outcome = 'released'
          }
        } catch {
          captured.acquiring = false
          captured.unknownAcquisition = true
          outcome = 'indeterminate'
        }
        captured.reply = answer(message.requestId, outcome)
      })()
      return true
    },
  }
}

/** In-process only: cleanup callbacks are stripped before any host RPC response. */
export type AgentOutputReservationAttempt = Reply<EditorOutputReservation> & {
  cleanup?: EditorOutputReservation
}

/** Abort sends an exact tombstone, so even an acquisition finishing late is released. */
export function createAgentOutputReservationClient(options: {
  sessionId: string
  expectedGeneration: number
  send(message: AgentOutputReservationRequest): void
  timeoutMs?: number
}) {
  type Entry = {
    release(): void
    finish(reply: Reply<EditorOutputReservation>): void
    fail(reply: Reply<EditorOutputReservation>): void
    timer: ReturnType<typeof setTimeout>
  }
  const entries = new Map<string, Entry>()
  const releaseReplies = new Map<string, (released: boolean) => void>()
  const releases = new Set<() => Promise<boolean>>()
  let disposed = false,
    attempts = 0
  return {
    reserve(signal: AbortSignal): Promise<AgentOutputReservationAttempt> {
      if (disposed || signal.aborted)
        return Promise.resolve({
          ok: false,
          code: 'aborted',
          message: 'Output reservation was canceled',
        })
      if (attempts >= 128)
        return Promise.resolve({
          ok: false,
          code: 'expired',
          message: 'Output reservation capacity reached',
        })
      attempts++
      const requestId = crypto.randomUUID()
      const message: AgentOutputReservationRequest = {
        type: 'agent-output-reserve',
        sessionId: options.sessionId,
        requestId,
        expectedGeneration: options.expectedGeneration,
      }
      return new Promise((resolve) => {
        let acknowledged = false
        let canceledReply: Reply<EditorOutputReservation> = {
          ok: false,
          code: 'aborted',
          message: 'Output reservation was canceled before removal',
        }
        let confirmation: Promise<boolean> | undefined
        const releaseConfirmed = (): Promise<boolean> => {
          if (acknowledged) return Promise.resolve(true)
          if (confirmation) return confirmation
          clearTimeout(entry.timer)
          signal.removeEventListener('abort', release)
          entries.delete(requestId)
          let finish!: (result: boolean) => void
          const promise = new Promise<boolean>((resolve) => {
            finish = resolve
          })
          confirmation = promise
          const timer = setTimeout(() => finish(false), options.timeoutMs ?? 30000)
          releaseReplies.set(requestId, (result) => {
            if (result) {
              acknowledged = true
              releases.delete(releaseConfirmed)
              releaseReplies.delete(requestId)
            }
            clearTimeout(timer)
            finish(result)
          })
          try {
            options.send({ ...message, type: 'agent-output-release' })
          } catch {
            clearTimeout(timer)
            finish(false)
          }
          void promise.then((result) => {
            confirmation = undefined
            resolve(
              result
                ? canceledReply
                : {
                    ok: false,
                    code: 'indeterminate',
                    message: 'Output reservation release must be reconciled',
                    cleanup: { release, releaseConfirmed },
                  },
            )
          })
          return promise
        }
        const release = () => {
          void releaseConfirmed()
        }
        releases.add(releaseConfirmed)
        const entry: Entry = {
          release,
          finish: (reply) =>
            resolve(reply.ok ? { ok: true, value: { release, releaseConfirmed } } : reply),
          fail: (reply) => {
            canceledReply = reply
            release()
          },
          timer: setTimeout(release, options.timeoutMs ?? 30000),
        }
        entries.set(requestId, entry)
        signal.addEventListener('abort', release, { once: true })
        try {
          options.send(message)
        } catch {
          release()
        }
      })
    },
    receive(value: unknown): boolean {
      if (
        !value ||
        typeof value !== 'object' ||
        (value as { type: string }).type !== 'agent-output-reserved'
      )
        return false
      const message = value as AgentOutputReservationResponse
      if (message.sessionId !== options.sessionId || typeof message.requestId !== 'string')
        return true
      const releaseReply = releaseReplies.get(message.requestId)
      if (releaseReply) {
        if (
          Object.keys(message).some(
            (key) => !['type', 'sessionId', 'requestId', 'outcome'].includes(key),
          )
        )
          releaseReply(false)
        else if (message.outcome === 'released') releaseReply(true)
        else if (message.outcome === 'indeterminate' || message.outcome === 'conflict')
          releaseReply(false)
        return true
      }
      const entry = entries.get(message.requestId)
      if (!entry) return true
      clearTimeout(entry.timer)
      if (
        Object.keys(message).some(
          (key) => !['type', 'sessionId', 'requestId', 'outcome'].includes(key),
        ) ||
        !['reserved', 'released', 'conflict', 'unsupported', 'indeterminate'].includes(
          message.outcome,
        )
      ) {
        entry.release()
        return true
      }
      if (message.outcome === 'reserved')
        entry.finish({ ok: true, value: { release: entry.release } })
      else {
        entry.fail({
          ok: false,
          code:
            message.outcome === 'unsupported'
              ? 'unsupported'
              : message.outcome === 'indeterminate'
                ? 'indeterminate'
                : 'conflict',
          message: 'The output editor could not reserve unchanged content',
        })
      }
      return true
    },
    cancel() {
      const active = entries.size > 0
      for (const entry of entries.values()) entry.release()
      return active
    },
    dispose() {
      disposed = true
      for (const entry of entries.values()) entry.release()
      for (const release of releases) void release()
    },
  }
}
