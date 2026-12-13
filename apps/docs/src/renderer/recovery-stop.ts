// SPDX-License-Identifier: Apache-2.0
// Kept apart from the save path (doc-bytes.ts), which loads on use: the controller and the
// mount need only this in Docs' first open.

let recovery: AbortController | null = null

/** the signal of the recovery copy being made, which `stopRecoveryBuild` aborts */
export function startRecoveryBuild(): AbortSignal {
  recovery = new AbortController()
  return recovery.signal
}

/**
 * A Save waits for the recovery copy being made. The save worker runs one build at a time, so
 * that copy gives way instead (docs/spec/quality.md, Saves and opens off the page).
 */
export function stopRecoveryBuild(): void {
  recovery?.abort()
  recovery = null
}
