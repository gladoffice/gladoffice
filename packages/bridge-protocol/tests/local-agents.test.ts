// SPDX-License-Identifier: Apache-2.0
// The local agents the user turns on outside the page (docs/spec/ai-acp.md, Turning local
// agents on).
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LOCAL_AGENT_SETTINGS,
  LOCAL_AGENTS,
  LOCAL_AGENT_IDS,
  isBuiltInRun,
  localAgentRun,
  normalizeLocalAgentSettings,
  splitCommandLine,
  type LocalAgentSettings,
} from '../src/index'

describe('local agents', () => {
  it('local agent settings are normalized and resolve only ticked agents while on', () => {
    expect(DEFAULT_LOCAL_AGENT_SETTINGS).toEqual({ enabled: false, agents: [], custom: '' })
    expect(LOCAL_AGENT_IDS).toEqual(['codex', 'copilot', 'cursor', 'opencode', 'kimi', 'custom'])
    expect(LOCAL_AGENTS.map((a) => a.id)).toEqual(LOCAL_AGENT_IDS.slice(0, -1))
    for (const junk of [undefined, null, 'on', 7, [], { enabled: 'yes' }])
      expect(normalizeLocalAgentSettings(junk)).toEqual(DEFAULT_LOCAL_AGENT_SETTINGS)
    expect(
      normalizeLocalAgentSettings({
        enabled: true,
        agents: ['opencode', 'bash', 'opencode', 'custom', 3],
        custom: 7,
      }),
    ).toEqual({ enabled: true, agents: ['opencode', 'custom'], custom: '' })
    expect(
      normalizeLocalAgentSettings({ enabled: true, agents: [], custom: 'x'.repeat(1025) }).custom,
    ).toBe('')

    const on: LocalAgentSettings = {
      enabled: true,
      agents: ['opencode', 'custom'],
      custom: '"/opt/my agent" --acp',
    }
    expect(localAgentRun(on, 'opencode')).toEqual({ command: 'opencode', args: ['acp'] })
    expect(localAgentRun(on, 'custom')).toEqual({ command: '/opt/my agent', args: ['--acp'] })
    // not ticked, unknown, off, an empty or unterminated custom line
    expect(localAgentRun(on, 'codex')).toBeNull()
    expect(localAgentRun(on, 'bash')).toBeNull()
    expect(localAgentRun({ ...on, enabled: false }, 'opencode')).toBeNull()
    expect(localAgentRun({ ...on, custom: '   ' }, 'custom')).toBeNull()
    expect(localAgentRun({ ...on, custom: '"open' }, 'custom')).toBeNull()

    expect(isBuiltInRun('copilot', { command: 'copilot', args: ['--acp', '--stdio'] })).toBe(true)
    expect(isBuiltInRun('copilot', { command: 'copilot', args: ['--acp'] })).toBe(false)
    expect(isBuiltInRun('copilot', { command: 'bash', args: ['--acp', '--stdio'] })).toBe(false)
    expect(isBuiltInRun('custom', { command: 'bash', args: [] })).toBe(false)
  })

  it('a command line splits into words like a shell without expanding anything', () => {
    expect(splitCommandLine('qodercli --acp')).toEqual(['qodercli', '--acp'])
    expect(splitCommandLine(`  "/a b/c" 'it''s' x\\ y "q\\"t" $HOME *  `)).toEqual([
      '/a b/c',
      'its',
      'x y',
      'q"t',
      '$HOME',
      '*',
    ])
    expect(splitCommandLine(`''`)).toEqual([''])
    expect(splitCommandLine('')).toEqual([])
    expect(splitCommandLine('"open')).toBeNull()
    expect(splitCommandLine("'open")).toBeNull()
  })
})
