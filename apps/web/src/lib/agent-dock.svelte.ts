// SPDX-License-Identifier: Apache-2.0

/** The shell conversation's id in the dock (never a tab id: those are UUIDs). */
export const SHELL_CONVERSATION = 'shell'

/** The dock's two tabs (docs/spec/shell.md, Agent dock › One AI button, two tabs). */
export type AgentDockTab = 'key' | 'assistant'
/**
 * Whether the agent dock is open, which tab it shows, and an explicit focus request counter.
 * Only an explicit user action (the AI button, its Menu row, the palette, the #/ai-settings
 * address, an editor's AI action, a dock tab) opens the dock, switches its tab or bumps the
 * counter; nothing else may move focus into it (docs/spec/shell.md, Agent dock).
 */
export const agentDock = $state<{ open: boolean; focusRequest: number; tab: AgentDockTab }>({
  open: false,
  focusRequest: 0,
  tab: 'key',
})
let settingsRead = false
/** The AI button opened the dock before the settings were read. */
let awaiting = false

/**
 * Opens the dock: on the assistant (the AI button), which the dock turns into the key tab
 * while no usable configuration exists; `tab` asks for one (the #/ai-settings address asks for
 * the key tab).
 */
export function openAgentDock(tab: AgentDockTab = 'assistant'): void {
  awaiting = false
  agentDock.tab = tab
  agentDock.open = true
  agentDock.focusRequest += 1
}
export function closeAgentDock(): void {
  agentDock.open = false
}
/**
 * The AI button: opens or closes the dock, on the assistant when `ready` (a usable
 * configuration), else on the key tab even while an old conversation is kept.
 */
export function toggleAgentDock(ready: boolean): void {
  if (agentDock.open) return closeAgentDock()
  openAgentDock(ready ? 'assistant' : 'key')
  awaiting = !settingsRead
}
/**
 * The AI settings are read (after the first paint, so the AI button can come before them): a
 * press that came first and still shows the key tab goes to the assistant when `ready`.
 */
export function agentSettingsRead(ready: boolean): void {
  settingsRead = true
  if (awaiting && ready && agentDock.open) showAgentDockTab('assistant')
  awaiting = false
}
/** A dock tab chosen by the user (or Go to AI assistant): it shows and takes the focus. */
export function showAgentDockTab(tab: AgentDockTab): void {
  agentDock.tab = tab
  agentDock.focusRequest += 1
}
