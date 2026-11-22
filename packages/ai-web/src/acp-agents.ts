// SPDX-License-Identifier: Apache-2.0
/**
 * The local agents the AI settings offer (docs/spec/ai-acp.md, Agents): the shared list of
 * `@gladoffice/bridge-protocol` (ids, names, programs) with how to install and log in to
 * each. Nothing is fetched at run time. Names are plain text, never GladOffice's branding;
 * the install and login lines are commands the user runs, never inside a translated
 * string. The page never starts a program itself: it names the agent, and the extension or
 * the desktop app takes the program from the user's own settings.
 */
import { LOCAL_AGENTS, type LocalAgentId } from '@gladoffice/bridge-protocol/local-agents'

interface AcpAgent {
  id: LocalAgentId
  name: string
  /** The command that installs it, or null. */
  install: string | null
  /**
   * The steps that log in to it in a terminal (the first is the command, later ones are
   * typed inside it), or null when it signs in by itself (ACP `authenticate`).
   */
  login: readonly string[] | null
}

const SETUP: Record<Exclude<LocalAgentId, 'custom'>, Pick<AcpAgent, 'install' | 'login'>> = {
  codex: { install: 'npm install -g @agentclientprotocol/codex-acp', login: null },
  copilot: { install: 'npm install -g @github/copilot', login: ['copilot', '/login'] },
  cursor: { install: 'curl https://cursor.com/install -fsS | bash', login: ['agent login'] },
  opencode: { install: 'npm install -g @opencode/cli', login: ['opencode auth login'] },
  kimi: {
    install: 'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash',
    login: ['kimi', '/login'],
  },
}

export const ACP_AGENTS: readonly AcpAgent[] = Object.freeze([
  ...LOCAL_AGENTS.map((agent) => ({ id: agent.id, name: agent.name, ...SETUP[agent.id] })),
  { id: 'custom', name: 'Custom agent', install: null, login: null },
] satisfies AcpAgent[])

export const acpAgent = (id: string | undefined): AcpAgent | undefined =>
  ACP_AGENTS.find((agent) => agent.id === id)
