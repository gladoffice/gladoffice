// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { AcpFailure, createAcpClient, type AcpClient } from '../src/acp-client'
import { nodeAgentHost, TEST_MCP } from './acp-node-host'

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

/** A client on the real fake agent, started through the test host. */
async function fakeAgent(args: string[] = []) {
  const updates: { sessionId: string; update: Record<string, unknown> }[] = []
  let send: (line: string) => void = () => {}
  const client: AcpClient = createAcpClient({
    send: (line) => send(line),
    onUpdate: (sessionId, update) => updates.push({ sessionId, update }),
    onPermission: async () => ({ outcome: 'cancelled' }),
    version: '1.2.3',
  })
  const custom = ['fake', ...args].join(' ')
  const handle = await nodeAgentHost({ custom }).start('custom', (event) =>
    event.type === 'line' ? client.receive(event.line) : client.close(),
  )
  send = handle.send
  stops.push(() => handle.stop())
  return { client, updates }
}
const said = (updates: { update: Record<string, unknown> }[]) =>
  updates
    .filter((u) => u.update.sessionUpdate === 'agent_message_chunk')
    .map((u) => (u.update.content as { text: string }).text)

describe('acp client', () => {
  it('acp client initializes, opens a session with our MCP server and prompts', async () => {
    const { client, updates } = await fakeAgent()
    await client.initialize()
    const sessionId = await client.newSession('/tmp/agent-work', [TEST_MCP])
    expect(sessionId).toBe('fake-session-1')
    const answer = await client.prompt(sessionId, 'cwd\nenv GLADOFFICE_LIVE_PAGE\nsay hello')
    expect(answer).toEqual({ stopReason: 'end_turn' })
    expect(said(updates)).toEqual(['/tmp/agent-work', 'page-1', 'hello'])
    expect(updates.every((u) => u.sessionId === sessionId)).toBe(true)
  })

  it("acp client authenticates with the agent's own method when the session needs it", async () => {
    const { client } = await fakeAgent(['--auth'])
    await client.initialize()
    // the fake agent accepts only its non-terminal method "agent-login"
    expect(await client.newSession('/tmp/agent-work', [TEST_MCP])).toBe('fake-session-1')

    const failing = await fakeAgent(['--auth', '--auth-fails'])
    await failing.client.initialize()
    const error = await failing.client.newSession('/tmp/w', [TEST_MCP]).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AcpFailure)
    expect((error as AcpFailure).problem).toBe('login')
    // the agent's error text (with its fake secret) never becomes the message
    expect((error as Error).message).not.toMatch(/sk-fake|Authentication/)
  })

  it('acp client answers unknown agent requests with method not found', async () => {
    const sent: string[] = []
    const client = createAcpClient({
      send: (line) => sent.push(line),
      onUpdate: () => {},
      onPermission: async () => ({ outcome: 'selected', optionId: 'yes' }),
    })
    client.receive(
      JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'fs/read_text_file', params: {} }),
    )
    client.receive('not json')
    client.receive(JSON.stringify({ jsonrpc: '2.0', id: 99, result: {} })) // unknown id: dropped
    client.receive(JSON.stringify({ jsonrpc: '2.0', method: 'whatever/notify', params: {} }))
    client.receive(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 'p1',
        method: 'session/request_permission',
        params: { sessionId: 's', toolCall: { title: 'Edit' }, options: [] },
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sent.map((line) => JSON.parse(line))).toEqual([
      { jsonrpc: '2.0', id: 7, error: { code: -32601, message: 'Method not found' } },
      { jsonrpc: '2.0', id: 'p1', result: { outcome: { outcome: 'selected', optionId: 'yes' } } },
    ])
  })

  it('gives up on initialize after its limit and fails waiting requests when the agent ends', async () => {
    const quick = createAcpClient({
      send: () => {},
      onUpdate: () => {},
      onPermission: async () => ({ outcome: 'cancelled' }),
      initializeMs: 50,
    })
    await expect(quick.initialize()).rejects.toMatchObject({ problem: 'start' })
    const waiting = createAcpClient({
      send: () => {},
      onUpdate: () => {},
      onPermission: async () => ({ outcome: 'cancelled' }),
    })
    const prompt = waiting.prompt('s', 'hi')
    waiting.close()
    await expect(prompt).rejects.toMatchObject({ problem: 'exited' })
  })
})
