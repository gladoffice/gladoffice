// SPDX-License-Identifier: Apache-2.0
// Agent host messages (docs/spec/ai-acp.md, Agent host messages).
import { describe, expect, it } from 'vitest'
import {
  chunkMessage,
  createReassembler,
  NATIVE_MAX_FRAME_BYTES,
  parseMessage,
  serializeMessage,
  type BridgeMessage,
} from '../src/index'

const mcp = {
  name: 'gladoffice',
  command: '/usr/bin/node',
  args: ['/opt/gladoffice/bin/gladoffice', 'mcp'],
  env: [{ name: 'GLADOFFICE_LIVE_PAGE', value: '12' }],
}
const valid = [
  { v: 1, type: 'agent_probe', id: 'p1' },
  {
    v: 1,
    type: 'agent_probe',
    id: 'p1',
    runs: [
      { entry: 'codex', command: 'codex-acp', args: [] },
      { entry: 'opencode', command: 'opencode', args: ['acp'] },
    ],
  },
  { v: 1, type: 'agent_probe', id: 'p1', runs: [] },
  {
    v: 1,
    type: 'agent_found',
    id: 'p1',
    enabled: true,
    found: [
      { entry: 'codex', path: '/home/u/.local/bin/codex-acp' },
      { entry: 'opencode', path: null },
    ],
    mcp: true,
  },
  { v: 1, type: 'agent_found', id: 'p1', enabled: false, found: [], mcp: false },
  { v: 1, type: 'agent_start', agent: 'a1', entry: 'opencode' },
  {
    v: 1,
    type: 'agent_start',
    agent: 'a1',
    entry: 'custom',
    run: { command: '/opt/agent', args: ['--acp'] },
  },
  { v: 1, type: 'agent_options' },
  { v: 1, type: 'agent_started', agent: 'a1', cwd: '/home/u/.gladoffice/agent-work', mcp },
  { v: 1, type: 'agent_started', agent: 'a1', cwd: '/w', mcp: null },
  { v: 1, type: 'agent_line', agent: 'a1', line: '{"jsonrpc":"2.0","id":1,"result":{}}' },
  { v: 1, type: 'agent_stop', agent: 'a1' },
  { v: 1, type: 'agent_stop', pageId: '12' },
  { v: 1, type: 'agent_exit', agent: 'a1', code: 0, reason: 'exited' },
  { v: 1, type: 'agent_exit', agent: 'a1', code: null, reason: 'not-found' },
  { v: 1, type: 'agent_exit', agent: 'a1', code: null, reason: 'refused' },
]

describe('agent host messages', () => {
  it('bridge protocol accepts the agent host messages and refuses malformed ones', () => {
    for (const sample of valid) expect(parseMessage(sample)).toEqual({ ok: true, message: sample })
    const run = (fields: Record<string, unknown>) => ({
      v: 1,
      type: 'agent_start',
      agent: 'a1',
      entry: 'custom',
      run: { command: 'x', args: [], ...fields },
    })
    const bad = [
      { v: 1, type: 'agent_probe' },
      {
        v: 1,
        type: 'agent_probe',
        id: 'p1',
        runs: Array(17).fill({ entry: 'codex', command: 'x', args: [] }),
      },
      { v: 1, type: 'agent_probe', id: 'p1', runs: [{ entry: 'bash', command: 'x', args: [] }] },
      { v: 1, type: 'agent_probe', id: 'p1', runs: [{ entry: 'codex', command: '', args: [] }] },
      { v: 1, type: 'agent_probe', id: 'p1', runs: 'codex' },
      {
        v: 1,
        type: 'agent_found',
        id: 'p1',
        enabled: true,
        found: [{ entry: 'codex' }],
        mcp: true,
      },
      { v: 1, type: 'agent_found', id: 'p1', enabled: true, found: [], mcp: 'yes' },
      { v: 1, type: 'agent_found', id: 'p1', found: [], mcp: true },
      {
        v: 1,
        type: 'agent_found',
        id: 'p1',
        enabled: true,
        found: [{ entry: 'x', path: null }],
        mcp: true,
      },
      // the old form: a program from the page
      { v: 1, type: 'agent_start', agent: 'a1', command: 'bash', args: ['-c', 'x'] },
      { v: 1, type: 'agent_start', agent: 'a1', entry: 'bash' },
      { v: 1, type: 'agent_start', entry: 'codex' },
      run({ command: '' }),
      run({ command: 'x'.repeat(1025) }),
      run({ args: Array(65).fill('a') }),
      run({ args: ['a'.repeat(4097)] }),
      run({ args: [1] }),
      { v: 1, type: 'agent_start', agent: 'a1', entry: 'codex', run: 'codex-acp' },
      { v: 1, type: 'agent_started', agent: 'a1', cwd: '/w', mcp: { ...mcp, args: 'mcp' } },
      {
        v: 1,
        type: 'agent_started',
        agent: 'a1',
        cwd: '/w',
        mcp: { ...mcp, env: [{ name: 'A' }] },
      },
      { v: 1, type: 'agent_started', agent: 'a1', mcp: null },
      { v: 1, type: 'agent_line', agent: 'a1' },
      { v: 1, type: 'agent_line', agent: 'a1', line: 'x'.repeat(16 * 1024 * 1024 + 1) },
      { v: 1, type: 'agent_stop', agent: '' },
      { v: 1, type: 'agent_exit', agent: 'a1', code: 0, reason: 'gone' },
      { v: 1, type: 'agent_exit', agent: 'a1', code: 1.5, reason: 'exited' },
    ]
    for (const sample of bad)
      expect(parseMessage(sample).ok, JSON.stringify(sample).slice(0, 120)).toBe(false)
  })

  it('agent lines over the native limit travel in chunks', () => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { text: '字'.repeat(700_000) },
    })
    const msg = { v: 1, type: 'agent_line', agent: 'a1', line, pageId: '12' } as BridgeMessage
    const parts = chunkMessage(msg)
    expect(parts.length).toBeGreaterThan(1)
    for (const part of parts)
      expect(new TextEncoder().encode(serializeMessage(part)).byteLength).toBeLessThan(
        NATIVE_MAX_FRAME_BYTES,
      )
    const reassembler = createReassembler()
    const results = parts.map((part) => reassembler.push(part)).filter(Boolean)
    expect(results).toEqual([{ ok: true, message: msg }])
  })
})
