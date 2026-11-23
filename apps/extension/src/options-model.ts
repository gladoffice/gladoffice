// SPDX-License-Identifier: Apache-2.0
// The options page's local agent settings as plain data, so they are tested without a DOM
// (docs/spec/ai-acp.md, Turning local agents on).
import {
  LOCAL_AGENTS,
  normalizeLocalAgentSettings,
  type LocalAgentId,
  type LocalAgentSettings,
} from '@gladoffice/bridge-protocol'

/** Where the options page keeps the settings in `chrome.storage.local`. */
export const AGENT_SETTINGS_KEY = 'localAgents'

/** The page's controls: the switch, "I understand", the ticked agents, the custom line. */
export interface OptionsForm {
  on: boolean
  understood: boolean
  agents: LocalAgentId[]
  custom: string
}

/** The agents offered, in order: the built-in ones, then the custom one. */
export const OPTION_AGENTS: readonly { id: LocalAgentId; name: string | null }[] = [
  ...LOCAL_AGENTS.map((agent) => ({ id: agent.id, name: agent.name })),
  { id: 'custom', name: null },
]

export function formFromSettings(stored: unknown): OptionsForm {
  const settings = normalizeLocalAgentSettings(stored)
  return {
    on: settings.enabled,
    understood: settings.enabled,
    agents: settings.agents,
    custom: settings.custom,
  }
}

/** What shows: the notice with "I understand" while the switch is on. */
export const optionsView = (form: OptionsForm) => ({
  notice: form.on,
  enabled: form.on && form.understood,
  customField: form.agents.includes('custom'),
})

/** One control's change on the options page. */
export type OptionsChange =
  | { kind: 'agent'; id: LocalAgentId; ticked: boolean }
  | { kind: 'custom'; custom: string }
  /** The switch turned off, or "I understand" unticked. */
  | { kind: 'off' }
  /** "I understand" ticked with the switch on: the one change that turns agents on. */
  | { kind: 'understood' }

/** Two settings are the same (the agents in the same order). */
export const sameSettings = (a: LocalAgentSettings, b: LocalAgentSettings) =>
  a.enabled === b.enabled &&
  a.custom === b.custom &&
  a.agents.length === b.agents.length &&
  a.agents.every((id, i) => b.agents[i] === id)

/**
 * The settings to save for one change, applied to what is `stored` now, never to the
 * tab's whole form; `seen` is what this tab last showed. Turning agents on needs the stored
 * settings to be still `seen` (a stale tab never turns them on): null then, save nothing.
 */
export function applyChange(
  stored: unknown,
  seen: LocalAgentSettings,
  change: OptionsChange,
): LocalAgentSettings | null {
  const now = normalizeLocalAgentSettings(stored)
  switch (change.kind) {
    case 'agent':
      return {
        ...now,
        agents: OPTION_AGENTS.map((a) => a.id).filter((id) =>
          id === change.id ? change.ticked : now.agents.includes(id),
        ),
      }
    case 'custom':
      return normalizeLocalAgentSettings({ ...now, custom: change.custom.trim() })
    case 'off':
      return { ...now, enabled: false }
    case 'understood':
      return sameSettings(now, normalizeLocalAgentSettings(seen)) ? { ...now, enabled: true } : null
  }
}
