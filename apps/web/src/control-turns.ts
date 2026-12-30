// SPDX-License-Identifier: Apache-2.0
/**
 * Turns for an outside AI's calls, which carry none (docs/spec/agent-rpc.md, Places): a call that
 * arrives while a tab_inspect is unanswered was written without its answer, so it is of its turn.
 */
/** Shared: a connection made again under the same reader name must not repeat a number. */
let last = 0

export function unmarkedTurns() {
  let turn = 0
  let open = 0
  return {
    /** The turn of a call that arrives now; undefined when nothing is being looked at. */
    now: () => (open ? turn : undefined),
    async look<T>(work: (turn: number) => Promise<T>): Promise<T> {
      if (!open++) turn = ++last
      try {
        return await work(turn)
      } finally {
        open--
      }
    },
  }
}
