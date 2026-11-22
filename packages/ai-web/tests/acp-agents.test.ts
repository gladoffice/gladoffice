// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { ACP_AGENTS, acpAgent } from '../src/acp-agents'

describe('local agent list', () => {
  it('the agent list has the default agents and no listing of excluded ones', () => {
    expect(ACP_AGENTS.map((a) => a.id)).toEqual([
      'codex',
      'copilot',
      'cursor',
      'opencode',
      'kimi',
      'custom',
    ])
    expect(ACP_AGENTS.map((a) => a.name)).toEqual([
      'Codex',
      'GitHub Copilot CLI',
      'Cursor CLI',
      'OpenCode',
      'Kimi Code',
      'Custom agent',
    ])
    expect(acpAgent('codex')!.install).toBe('npm install -g @agentclientprotocol/codex-acp')
    expect(acpAgent('copilot')!.login).toEqual(['copilot', '/login'])
    expect(acpAgent('unknown')).toBeUndefined()
    // no program, name or install line of an excluded agent, not even in passing
    const text = JSON.stringify(ACP_AGENTS).toLowerCase()
    for (const excluded of ['claude', 'gemini', 'antigravity', 'amp'])
      expect(text).not.toMatch(new RegExp(`\\b${excluded}\\b`))
  })
})
