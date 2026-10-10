// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the agent dock is open, and an explicit focus request counter. Only an
 * explicit user action (header toggle, palette, an editor's AI action) opens the
 * dock or bumps the counter; nothing else may move focus into it.
 */
export const agentDock = $state({ open: false, focusRequest: 0 })

export function openAgentDock(): void {
  agentDock.open = true
  agentDock.focusRequest += 1
}
export function closeAgentDock(): void {
  agentDock.open = false
}
export function toggleAgentDock(): void {
  if (agentDock.open) closeAgentDock()
  else openAgentDock()
}
