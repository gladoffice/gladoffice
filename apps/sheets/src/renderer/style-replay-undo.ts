// SPDX-License-Identifier: Apache-2.0
/**
 * Formula-safe Undo/Redo for style-only cell mutations.
 *
 * Univer's command service stamps every mutation it runs with the id of the
 * enclosing command (`params.trigger`). Undo and Redo run the stored
 * mutations inside the Undo/Redo command, so a style-only
 * `sheet.mutation.set-range-values` loses its original style trigger. The
 * formula controllers then read the style-only payload as cells without
 * formulas and clear the formulas underneath it.
 *
 * `preserveStyleReplay` rewrites such entries in a history item to a mutation
 * that runs the same cell mutation with `onlyLocal`, which the formula
 * controllers skip. The cell mutation itself still runs, so the App journal
 * listener records the style change as before.
 */
import { CommandType, ICommandService, type IMutationInfo } from '@univerjs/core'
import type { UniverRuntime } from './univer-state'

export const STYLE_REPLAY_MUTATION = 'gladoffice.mutation.replay-style'
const SET_RANGE_VALUES_MUTATION = 'sheet.mutation.set-range-values'
const registered = new WeakSet<UniverRuntime['univer']>()

/** Registers the replay mutation once per Univer instance. Idempotent; call it
 * before history that may contain the mutation is replayed on a runtime. */
export function ensureStyleReplayMutation(runtime: UniverRuntime): void {
  if (registered.has(runtime.univer)) return
  registered.add(runtime.univer)
  runtime.univer
    .__getInjector()
    .get(ICommandService)
    .registerCommand({
      id: STYLE_REPLAY_MUTATION,
      type: CommandType.MUTATION,
      handler: (accessor, payload) =>
        accessor
          .get(ICommandService)
          .syncExecuteCommand(SET_RANGE_VALUES_MUTATION, payload, { onlyLocal: true }),
    })
}

function styleOnly(mutation: IMutationInfo): boolean {
  if (mutation.id !== SET_RANGE_VALUES_MUTATION) return false
  const params = mutation.params as { cellValue?: Record<string, Record<string, unknown>> }
  const cells = Object.values(params.cellValue ?? {}).flatMap((row) => Object.values(row))
  return (
    cells.length > 0 &&
    cells.every(
      (cell) => !!cell && typeof cell === 'object' && Object.keys(cell).length === 1 && 's' in cell,
    )
  )
}

/** Rewrites the style-only cell mutations of one history item in place. */
export function preserveStyleReplay(runtime: UniverRuntime, mutations: IMutationInfo[]): void {
  for (let index = 0; index < mutations.length; index++) {
    const mutation = mutations[index]!
    if (!styleOnly(mutation)) continue
    ensureStyleReplayMutation(runtime)
    mutations[index] = { id: STYLE_REPLAY_MUTATION, params: mutation.params }
  }
}
