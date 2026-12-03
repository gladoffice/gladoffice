// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the agent dock is open, and an explicit focus request counter. Only an explicit
 * user action (the AI button, its Menu row, the palette, the #/ai-settings address, an
 * editor's AI action) opens the dock or bumps the counter; nothing else may move focus into
 * it (docs/spec/shell.md, Agent dock).
 */
export const agentDock = $state({ open: false, focusRequest: 0 })

/** Opens the dock: its AI settings over Home (the #/ai-settings address), else the assistant. */
export function openAgentDock(): void {
  agentDock.open = true
  agentDock.focusRequest += 1
}
export function closeAgentDock(): void {
  agentDock.open = false
}
/** The AI button: opens or closes the dock, with the settings while no provider is configured. */
export function toggleAgentDock(): void {
  if (agentDock.open) closeAgentDock()
  else openAgentDock()
}
