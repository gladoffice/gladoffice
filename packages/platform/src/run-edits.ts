// SPDX-License-Identifier: Apache-2.0
/**
 * An assistant's runs in an editor's undo history, and the last one heard before and after
 * it (docs/spec/ai.md, Hear an AI edit before it is kept). Before and After are the
 * history's own Undo and Redo, so the document shown, heard and saved is always one state.
 */
import type { AgentListening, ListenRequest, UndoStatus } from './agent'
import { AgentSurfaceError } from './agent-surface'

/**
 * The editor's history. A step is told by an id, never by the state it left: the runs outlive
 * the history, so a state would keep a dropped edit's sound in memory.
 */
export interface RunHistory<S extends string | number> {
  /** the latest `count` steps, the newest last; fewer when there are fewer */
  latest(count: number): S[]
  /** the step Redo would bring back */
  next(): S | undefined
  /** the latest `count` steps become one, told as the newest was */
  join(count: number): void
  /** Undo or Redo; what plays goes on at the same place. False when the editor refuses. */
  step(to: 'undo' | 'redo'): boolean
}

const refused = (side: AgentListening['shown']) =>
  new AgentSurfaceError(
    'forbidden',
    side === 'before'
      ? 'The editor refused Undo; the edit stays.'
      : 'The editor refused Redo; the edit is not back.',
  )

export function createRunEdits<S extends string | number>(history: RunHistory<S>) {
  const runs = new Map<string, S[]>()
  let open: { runId: string; step: S; shown: AgentListening['shown'] } | null = null
  const latest = (steps: S[]) => {
    const now = history.latest(steps.length)
    return now.length === steps.length && now.every((step, i) => step === steps[i])
  }
  /** the side the open choice shows; one the history has left is closed */
  const shown = (): AgentListening['shown'] | undefined => {
    if (!open) return undefined
    if (latest([open.step])) return (open.shown = 'after')
    // the person's own Undo of the run is their answer: no later message may redo it
    if (open.shown === 'before' && history.next() === open.step) return 'before'
    open = null
    return undefined
  }
  return {
    /** the run made the latest step */
    add(runId: string): void {
      runs.set(runId, [...(runs.get(runId) ?? []), ...history.latest(1)])
    },
    /** The run's steps become one, with the run it continues, and can be heard. */
    end(runId: string, run: { outside: boolean; continues?: string | undefined }): void {
      const own = runs.get(runId)
      if (!own || run.outside || !latest(own)) return
      const joined = [...((run.continues && runs.get(run.continues)) || []), ...own]
      const steps = latest(joined) ? joined : own
      if (steps !== own && run.continues) runs.delete(run.continues)
      history.join(steps.length)
      const step = own.at(-1)!
      runs.set(runId, [step])
      open = { runId, step, shown: 'after' }
    },
    listen({ show, keep }: ListenRequest): AgentListening | null {
      const now = shown()
      const wanted = keep ? 'after' : show
      if (open && now && wanted && wanted !== now) {
        if (wanted === 'before') open.shown = wanted
        // refused, as while the file is open in another window: nothing is shown or kept
        if (!history.step(wanted === 'before' ? 'undo' : 'redo')) {
          open.shown = now
          throw refused(wanted)
        }
      }
      const side = shown()
      if (keep) open = null
      return open && side ? { runId: open.runId, shown: side } : null
    },
    undoRun(runId: string): UndoStatus {
      const steps = runs.get(runId)
      if (!steps) return 'gone'
      const chosen = open?.runId === runId ? shown() : undefined
      if (chosen !== 'before') {
        if (!latest(steps)) return 'not-latest'
        // refused, as while the file is open in another window
        if (!steps.every(() => history.step('undo'))) throw refused('before')
      }
      if (chosen) open = null
      runs.delete(runId)
      return 'undone'
    },
  }
}
