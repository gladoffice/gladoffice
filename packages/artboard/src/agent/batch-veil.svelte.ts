// SPDX-License-Identifier: Apache-2.0
/** What stops the batch of the AI's edits the canvas is veiled for (docs/spec/agent-editors.md, The veil). */
export const batchVeil = $state<{ stop: (() => void) | null }>({ stop: null })
