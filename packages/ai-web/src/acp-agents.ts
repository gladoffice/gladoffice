// SPDX-License-Identifier: Apache-2.0
/**
 * The local agents the AI settings offer (docs/spec/ai-acp.md, Agents): a static list,
 * nothing fetched at run time. Names are plain text, never GladOffice's branding; the
 * install and login lines are commands the user runs, never inside a translated string.
 */

export type AcpAgentId = 'codex' | 'copilot' | 'cursor' | 'opencode' | 'kimi' | 'custom'

export interface AcpAgent {
  id: AcpAgentId
  name: string
  /** The program and its arguments; empty for the custom agent (the user types it). */
  command: string
  args: readonly string[]
  /** The command that installs it, or null. */
  install: string | null
  /**
   * The steps that log in to it in a terminal (the first is the command, later ones are
   * typed inside it), or null when it signs in by itself (ACP `authenticate`).
   */
  login: readonly string[] | null
}

export const ACP_AGENTS: readonly AcpAgent[] = Object.freeze([
  {
    id: 'codex',
    name: 'Codex',
    command: 'codex-acp',
    args: [],
    install: 'npm install -g @agentclientprotocol/codex-acp',
    login: null,
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    command: 'copilot',
    args: ['--acp', '--stdio'],
    install: 'npm install -g @github/copilot',
    login: ['copilot', '/login'],
  },
  {
    id: 'cursor',
    name: 'Cursor CLI',
    command: 'agent',
    args: ['acp'],
    install: 'curl https://cursor.com/install -fsS | bash',
    login: ['agent login'],
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    command: 'opencode',
    args: ['acp'],
    install: 'npm install -g @opencode/cli',
    login: ['opencode auth login'],
  },
  {
    id: 'kimi',
    name: 'Kimi Code',
    command: 'kimi',
    args: ['acp'],
    install: 'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash',
    login: ['kimi', '/login'],
  },
  { id: 'custom', name: 'Custom agent', command: '', args: [], install: null, login: null },
] satisfies AcpAgent[])

export const acpAgent = (id: string | undefined): AcpAgent | undefined =>
  ACP_AGENTS.find((agent) => agent.id === id)

/**
 * A command line split into words the way a shell would, without expanding anything:
 * whitespace separates words, single quotes keep everything literally, double quotes keep
 * spaces (a backslash there escapes `"` and `\`), and a backslash outside quotes escapes
 * the next character. Null for an unterminated quote.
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

/** The program and arguments to start for an agent (the custom one's typed line), or null. */
export function agentCommand(
  id: string | undefined,
  custom?: string,
): { command: string; args: string[] } | null {
  const agent = acpAgent(id)
  if (!agent) return null
  if (agent.id !== 'custom') return { command: agent.command, args: [...agent.args] }
  const words = splitCommandLine(custom ?? '')
  if (!words?.length || !words[0]) return null
  return { command: words[0], args: words.slice(1) }
}
