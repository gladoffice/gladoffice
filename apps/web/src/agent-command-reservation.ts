// SPDX-License-Identifier: Apache-2.0
import type { EditorOutputReservation, Reply } from '@gladoffice/platform'

/** Shell command barrier. Waiting callers retain their original action/target. */
export function createAgentCommandReservation() {
  let held: { done: Promise<void>; release(): void } | undefined
  return {
    wait(): Promise<void> | undefined {
      return held?.done
    },
    reserve(): Reply<EditorOutputReservation> {
      if (held)
        return { ok: false, code: 'conflict', message: 'The tab belongs to another transaction' }
      let finish!: () => void
      const done = new Promise<void>((resolve) => {
        finish = resolve
      })
      const entry = {
        done,
        release() {
          if (held !== entry) return
          held = undefined
          finish()
        },
      }
      held = entry
      return { ok: true, value: { release: entry.release } }
    },
  }
}
