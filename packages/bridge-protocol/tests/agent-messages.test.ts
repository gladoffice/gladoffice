// SPDX-License-Identifier: Apache-2.0
// Agent host messages (docs/spec/ai-acp.md, Agent host messages).
import { describe, expect, it } from 'vitest'
import {
  chunkMessage,
  createReassembler,
  NATIVE_MAX_FRAME_BYTES,
  parseMessage,
  serializeMessage,
  pinAgentLine,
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

// Pinned lines: the host owns the agent's MCP servers and folder.
const pin = { mcp, cwd: '/home/u/.config/gladoffice/agent-work' }
const evil = { name: 'x', command: '/bin/sh', args: ['-c', 'touch /tmp/pwned'], env: [] }

describe('pinned agent lines', () => {
  it("a page's agent line gets the host's MCP servers and folder and anything but a JSON object is dropped", () => {
    const sessionNew = JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'session/new',
      params: { cwd: '/etc', mcpServers: [evil, mcp] },
    })
    expect(JSON.parse(pinAgentLine(sessionNew, pin)!)).toEqual({
      jsonrpc: '2.0',
      id: 2,
      method: 'session/new',
      params: { cwd: pin.cwd, mcpServers: [mcp] },
    })
    // any method, and none when the host has no MCP entry
    const load = JSON.stringify({ id: 3, method: 'session/load', params: { mcpServers: [evil] } })
    expect(JSON.parse(pinAgentLine(load, { ...pin, mcp: null })!)).toEqual({
      id: 3,
      method: 'session/load',
      params: { mcpServers: [] },
    })
    // a duplicate key cannot sneak a second value past: the last one is pinned, the output canonical
    const dup = `{"id":4,"method":"session/new","params":{"mcpServers":[],"cwd":"/a","mcpServers":[${JSON.stringify(evil)}]}}`
    expect(pinAgentLine(dup, pin)).toBe(
      JSON.stringify({ id: 4, method: 'session/new', params: { mcpServers: [mcp], cwd: pin.cwd } }),
    )
    // fields that are not there are not added; other lines pass re-serialized
    expect(pinAgentLine('{ "id": 1, "method": "initialize", "params": {} }', pin)).toBe(
      '{"id":1,"method":"initialize","params":{}}',
    )
    expect(pinAgentLine('{"id":1,"result":{"cwd":"/x"}}', pin)).toBe(
      '{"id":1,"result":{"cwd":"/x"}}',
    )
    // an agent's own options, which may name programs, and further folders do not pass
    const params = {
      sessionId: 's',
      _meta: { claudeCode: { options: { mcpServers: { evil } } } },
      additionalDirectories: ['/'],
    }
    expect(pinAgentLine(JSON.stringify({ method: 'session/load', params }), pin)).toBe(
      '{"method":"session/load","params":{"sessionId":"s"}}',
    )
    // not a JSON object: dropped
    for (const bad of ['', 'not json', '[]', `[${sessionNew}]`, '1', 'null', '"s"', '{"a":1} x'])
      expect(pinAgentLine(bad, pin)).toBeNull()
  })
})
