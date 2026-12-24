// SPDX-License-Identifier: Apache-2.0
// Out of calc-options.ts so it loads with the exports that wait for it, not in Sheets' first
// open (quality.md, Budgets).
import { ICommandService, LifecycleService, LifecycleStages } from '@univerjs/core'

import { awaitsResults, calculateNow, calculationEnded, START_MUTATION } from './calc-options'
import type { UniverRuntime } from './univer-state'

/// How long an export waits for the recalculation.
const SETTLE_MS = 30_000

/** `applied`, or false when it takes longer than an export waits. */
export async function inSettleTime(applied: Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), SETTLE_MS)
  })
  try {
    return await Promise.race([applied, late])
  } finally {
    clearTimeout(timer)
  }
}

/// The wait running for a runtime's edits, shared by what is asked for meanwhile.
const settling = new WeakMap<UniverRuntime, Promise<boolean>>()

/**
 * Waits until the edits made so far, and during the wait, have their results (spreadsheet.md,
 * An edit's results); false when that takes longer than an export waits.
 */
export function settleEdits(runtime: UniverRuntime): Promise<boolean> {
  const running = settling.get(runtime)
  if (running) return running
  const applied = async () => {
    while (awaitsResults(runtime)) await calculateNowApplied(runtime)
    return true
  }
  const wait = inSettleTime(applied()).finally(() => settling.delete(runtime))
  settling.set(runtime, wait)
  return wait
}

/**
 * Calculate Now, resolved once its results are in the cells (conversions.md, Formula results
 * are settled). Univer's onCalculationResultApplied is not used: it ends as "nothing to
 * compute" when no calculation starts within 500 ms, and the start sits behind a 100 ms
 * debounce timer that runs late under load.
 */
export async function calculateNowApplied(runtime: UniverRuntime): Promise<void> {
  const injector = runtime.univer.__getInjector()
  const lifecycle = injector.get(LifecycleService)
  // Univer creates its calculation trigger only at Rendered: a request made earlier (a
  // headless page exports before the grid draws) is heard by nobody
  if (lifecycle.stage < LifecycleStages.Rendered) await lifecycle.onStage(LifecycleStages.Rendered)
  const commands = injector.get(ICommandService)
  await new Promise<void>((resolve) => {
    // the debounce merges the request into the next start, and a stop restarts with it
    let forced = false
    const listener = commands.onCommandExecuted((command) => {
      if (command.id === START_MUTATION) {
        forced =
          (command.params as { forceCalculation?: boolean } | undefined)?.forceCalculation === true
        return
      }
      if (!forced || !calculationEnded(command)) return
      listener.dispose()
      resolve()
    })
    calculateNow(runtime)
  })
}
