// SPDX-License-Identifier: Apache-2.0
import type { Component } from 'svelte'

/**
 * The veil over the canvas while a batch of the AI's edits runs (docs/spec/agent-editors.md, The
 * veil). The component comes with the surface that shows it, so opening an editor does not load it.
 */
export const batchVeil = $state<{
  shown: { view: Component<{ stop: () => void }>; stop: () => void } | null
}>({ shown: null })
