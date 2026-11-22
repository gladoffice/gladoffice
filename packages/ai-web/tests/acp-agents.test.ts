// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { ACP_AGENTS, agentCommand, splitCommandLine } from '../src/acp-agents'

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
    expect(agentCommand('codex')).toEqual({ command: 'codex-acp', args: [] })
    expect(agentCommand('copilot')).toEqual({ command: 'copilot', args: ['--acp', '--stdio'] })
    expect(agentCommand('cursor')).toEqual({ command: 'agent', args: ['acp'] })
    expect(agentCommand('opencode')).toEqual({ command: 'opencode', args: ['acp'] })
    expect(agentCommand('kimi')).toEqual({ command: 'kimi', args: ['acp'] })
    expect(ACP_AGENTS.find((a) => a.id === 'codex')!.install).toBe(
      'npm install -g @agentclientprotocol/codex-acp',
    )
    // no program, name or install line of an excluded agent, not even in passing
    const text = JSON.stringify(ACP_AGENTS).toLowerCase()
    for (const excluded of ['claude', 'gemini', 'antigravity', 'amp'])
      expect(text).not.toMatch(new RegExp(`\\b${excluded}\\b`))
  })

  it('splits a custom command line like a shell, without expanding anything', () => {
    expect(splitCommandLine('qodercli --acp')).toEqual(['qodercli', '--acp'])
    expect(splitCommandLine(`  "/opt/My Agent/bin" --name 'a b' x\\ y  `)).toEqual([
      '/opt/My Agent/bin',
      '--name',
      'a b',
      'x y',
    ])
    expect(splitCommandLine('agent $HOME ~ *.ts')).toEqual(['agent', '$HOME', '~', '*.ts'])
    expect(splitCommandLine(`a "say \\"hi\\"" ''`)).toEqual(['a', 'say "hi"', ''])
    expect(splitCommandLine('a "open')).toBeNull()
    expect(agentCommand('custom', '  ')).toBeNull()
    expect(agentCommand('custom', 'node /x/agent.mjs --auth')).toEqual({
      command: 'node',
      args: ['/x/agent.mjs', '--auth'],
    })
    expect(agentCommand('unknown')).toBeNull()
  })
})
