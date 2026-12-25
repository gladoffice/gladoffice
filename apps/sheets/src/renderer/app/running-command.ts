// SPDX-License-Identifier: Apache-2.0

/// What the gate before a command (command-gates.ts) leaves for the journal after it
/// (sheet-listeners.ts).
export const runningCommand: {
  /** source sheet of an in-flight copy-sheet command: the next insert-sheet mutation is that copy
   *  and must journal as a duplicate, not a blank add */
  copySource?: string | undefined
  /** ends the reading of the command that runs: the grid's own menu runs those that change what a
   *  filter hides in no batch */
  endStep?: (() => void) | undefined
} = {}
