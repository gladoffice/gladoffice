// SPDX-License-Identifier: Apache-2.0
import { ai } from './workspace/state.svelte'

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

/**
 * Opens the dock: on the key tab until a usable configuration exists, else on the assistant
 * (the AI button); `tab` asks for one (the #/ai-settings address asks for the key tab).
 */
export function openAgentDock(tab?: AgentDockTab): void {
  agentDock.tab = tab ?? (ai.available ? 'assistant' : 'key')
  agentDock.open = true
  agentDock.focusRequest += 1
}
export function closeAgentDock(): void {
  agentDock.open = false
}
/** The AI button: opens or closes the dock. */
export function toggleAgentDock(): void {
  if (agentDock.open) closeAgentDock()
  else openAgentDock()
}
/** A dock tab chosen by the user (or Go to AI assistant): it shows and takes the focus. */
export function showAgentDockTab(tab: AgentDockTab): void {
  agentDock.tab = tab
  agentDock.focusRequest += 1
}
