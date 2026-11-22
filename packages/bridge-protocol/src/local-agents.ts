// SPDX-License-Identifier: Apache-2.0
// The local agents a page may ask its agent host to start, and the user's settings that
// allow them (docs/spec/ai-acp.md, Turning local agents on). The settings live outside
// the page: in the browser extension's storage and in the desktop app's settings file.
// The list is `local-agents.json`, which the desktop app reads too.
import list from './local-agents.json'

export const LOCAL_AGENT_IDS = ['codex', 'copilot', 'cursor', 'opencode', 'kimi', 'custom'] as const
export type LocalAgentId = (typeof LOCAL_AGENT_IDS)[number]

/** A built-in agent: its plain-text name and the program it runs. */
export interface LocalAgent {
  id: Exclude<LocalAgentId, 'custom'>
  name: string
  command: string
  args: readonly string[]
}
export const LOCAL_AGENTS: readonly LocalAgent[] = Object.freeze(list as LocalAgent[])

/** What the user turned on: the switch, the ticked agents and the custom command line. */
export interface LocalAgentSettings {
  enabled: boolean
  agents: LocalAgentId[]
  custom: string
}
export const DEFAULT_LOCAL_AGENT_SETTINGS: Readonly<LocalAgentSettings> = Object.freeze({
  enabled: false,
  agents: [] as LocalAgentId[],
  custom: '',
})
/** The longest custom command line (`agent_start`'s command limit). */
export const MAX_CUSTOM_COMMAND = 1024

/** A program and its arguments. */
export interface AgentProgram {
  command: string
  args: string[]
}

export const isLocalAgentId = (value: unknown): value is LocalAgentId =>
  (LOCAL_AGENT_IDS as readonly unknown[]).includes(value)

/** Settings read from storage, whatever they hold: unknown ids dropped, off unless `true`. */
export function normalizeLocalAgentSettings(value: unknown): LocalAgentSettings {
  const v =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  const agents = Array.isArray(v.agents) ? v.agents.filter(isLocalAgentId) : []
  const custom =
    typeof v.custom === 'string' && v.custom.length <= MAX_CUSTOM_COMMAND ? v.custom : ''
  return { enabled: v.enabled === true, agents: [...new Set(agents)], custom }
}

/**
 * A command line split into words the way a shell would, without expanding anything:
 * whitespace separates words, single quotes keep everything literally, double quotes keep
 * spaces (a backslash there escapes `"` and `\`), and a backslash outside quotes escapes
 * the next character. Null for an unterminated quote. The desktop app's Rust copy
 * (`local_agents.rs`) follows it.
 */
export function splitCommandLine(line: string): string[] | null {
  const words: string[] = []
  let word = ''
  let inWord = false
  let quote: "'" | '"' | null = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (quote === "'") {
      if (c === "'") quote = null
      else word += c
    } else if (quote === '"') {
      if (c === '"') quote = null
      else if (c === '\\' && (line[i + 1] === '"' || line[i + 1] === '\\')) word += line[++i]
      else word += c
    } else if (c === "'" || c === '"') {
      quote = c
      inWord = true
    } else if (c === '\\' && i + 1 < line.length) {
      word += line[++i]
      inWord = true
    } else if (/\s/.test(c)) {
      if (inWord) words.push(word)
      word = ''
      inWord = false
    } else {
      word += c
      inWord = true
    }
  }
  if (quote) return null
  if (inWord) words.push(word)
  return words
}

/** The program of an agent the settings allow now (on and ticked), else null. */
export function localAgentRun(settings: LocalAgentSettings, id: string): AgentProgram | null {
  if (!settings.enabled || !isLocalAgentId(id) || !settings.agents.includes(id)) return null
  if (id !== 'custom') {
    const agent = LOCAL_AGENTS.find((a) => a.id === id)
    return agent ? { command: agent.command, args: [...agent.args] } : null
  }
  const words = splitCommandLine(settings.custom)
  if (!words?.length || !words[0]) return null
  return { command: words[0], args: words.slice(1) }
}

/** Whether `run` is exactly the built-in agent `id`'s program (never true for `custom`). */
export function isBuiltInRun(id: string, run: AgentProgram): boolean {
  const agent = LOCAL_AGENTS.find((a) => a.id === id)
  return (
    !!agent &&
    run.command === agent.command &&
    run.args.length === agent.args.length &&
    run.args.every((arg, i) => arg === agent.args[i])
  )
}
