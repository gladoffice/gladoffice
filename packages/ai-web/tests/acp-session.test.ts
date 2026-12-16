// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { AgentHost, AgentHostEvent } from '@gladoffice/platform'
import { createAcpSession, type AcpSessionOptions } from '../src/acp-session'
import type { AgentSession, AgentSessionSnapshot } from '../src/agent-session-types'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import { editor } from './agent-session-fixtures'
import { nodeAgentHost, TEST_MCP } from './acp-node-host'

const store = vi.hoisted(() => ({ get: vi.fn(async () => null), set: vi.fn(async () => {}) }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

const sessions: AgentSession[] = []
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  await forgetConfiguration()
})
const TAB = { id: 'tab-7', title: 'Quarterly report', kind: 'docs' }
/** Open a session on the custom agent, ticked on `host` with the command line `custom`. */
async function open(
  custom: string,
  host: AgentHost | null = nodeAgentHost({ custom }),
  extra: Partial<AcpSessionOptions> = {},
  agent = 'custom',
) {
  await setConfiguration({
    provider: 'acp',
    agent,
    apiKey: '',
    model: '',
    remember: false,
    verified: true,
  })
  const seen: AgentSessionSnapshot[] = []
  const session = createAcpSession({
    sessionId: 'session-1',
    host: () => host ?? undefined,
    tab: () => TAB,
    instructions: async () => '\n\nStanding: be brief.',
    ...extra,
  })
  sessions.push(session)
  session.subscribe((snapshot) => seen.push(snapshot))
  return { session, seen, host }
}
const lastAnswer = (snapshot: AgentSessionSnapshot) =>
  snapshot.displayMessages?.filter((m) => m.role === 'assistant').at(-1)?.text

describe('acp session', () => {
  it('acp session streams text and tool calls into the snapshot', async () => {
    const { session, seen } = await open('fake')
    const result = await session.send({ text: 'think about it\nsay Hello\ntool Insert text' })
    expect(result).toMatchObject({ outcome: 'finished', text: 'Hello', error: null })
    expect(seen.some((s) => s.phase === 'thinking')).toBe(true)
    expect(seen.some((s) => s.status === 'running')).toBe(true)
    const final = session.snapshot
    expect(final.status).toBe('idle')
    expect(final.text).toBe('Hello')
    expect(final.tools).toEqual([
      {
        call: { id: expect.any(String), name: 'Insert text', input: { title: 'Insert text' } },
        execution: { output: 'done', isError: false, summary: 'Insert text' },
      },
    ])
    expect(final.runs).toEqual([])
    expect(await session.undo(result.runId)).toMatchObject({ ok: false, code: 'unsupported' })
    // snapshots are frozen, one per change, and never shared mutable state
    expect(
      Object.isFrozen(final) && Object.isFrozen(final.tools) && Object.isFrozen(final.tools[0]),
    ).toBe(true)
    expect(new Set(seen).size).toBe(seen.length)
    // the first prompt names the tab and the live tools; a later one carries only the text
    await session.send({ text: 'plain words' })
    const first = lastAnswer(session.snapshot)!
    expect(first).toBe('echo: plain words')
    await session.clear()
    await session.send({ text: 'new chat words' })
    const echoed = lastAnswer(session.snapshot)!
    expect(echoed).toContain('"Quarterly report"')
    expect(echoed).toContain('"tab-7"')
    expect(echoed).toContain('live_tab_execute')
    expect(echoed).toContain('Standing: be brief.')
    expect(echoed.endsWith('\n\nnew chat words')).toBe(true)
  })

  it('the Home conversation’s first prompt says where the user is and names no document', async () => {
    const { session } = await open('fake', undefined, {
      tab: () => undefined,
      where: () => 'On Home.',
    })
    await session.send({ text: 'Where are Settings?' })
    const echoed = lastAnswer(session.snapshot)!
    expect(echoed).toContain('On Home.')
    expect(echoed).toContain('live_find_control')
    expect(echoed).not.toMatch(/active tab|live_tab_inspect/)
  })

  it('returns the inspected selection without publishing it during an active run', async () => {
    const { surface } = editor()
    const { session } = await open('fake', nodeAgentHost(), { surface })
    const run = session.send({ text: 'wait' })
    await vi.waitFor(() => expect(session.snapshot.status).toBe('running'))
    const before = session.snapshot
    expect(await session.inspect({ selectionId: 'picked' })).toMatchObject({
      ok: true,
      value: { selection: { id: 'picked' } },
    })
    expect(session.snapshot).toBe(before)
    await session.stop()
    await run
  })

  it('acp session asks the panel for permission and answers allow and deny', async () => {
    const { session } = await open('fake')
    for (const [allow, word] of [
      [true, 'allowed'],
      [false, 'denied'],
    ] as const) {
      const done = session.send({ text: 'permission Edit the heading' })
      await vi.waitFor(() => expect(session.snapshot.confirm).toBeTruthy())
      expect(session.snapshot.confirm).toEqual({
        id: expect.any(String),
        tool: 'Edit the heading',
        notice: null,
      })
      session.confirm('unknown-id', true)
      session.confirm(session.snapshot.confirm!.id, allow)
      expect((await done).text).toBe(word)
      expect(session.snapshot.confirm).toBeNull()
    }
  })

  it('Allow selects the first allow_once option, falling back to allow_always; Deny the first reject_once, falling back to reject_always', async () => {
    // an Allow that picked allow_always would give the agent a standing permission
    const { session } = await open('fake')
    for (const [command, allow, word] of [
      ['permission', true, 'allowed'],
      ['permission-reversed', true, 'allowed'],
      ['permission-always', true, 'allowed always'],
      ['permission-reversed', false, 'denied'],
      ['permission-always', false, 'denied always'],
    ] as const) {
      const done = session.send({ text: `${command} Delete the table` })
      await vi.waitFor(() => expect(session.snapshot.confirm).toBeTruthy())
      session.confirm(session.snapshot.confirm!.id, allow)
      expect((await done).text, `${command} ${allow}`).toBe(word)
    }
  })

  it('a host that asks in its own dialog answers the agent; the panel only waits', async () => {
    // the desktop app's main process (agent-guard.ts): it answers Reject itself, and the
    // page's answers stop there
    const inner = nodeAgentHost({ custom: 'fake' })
    const pageAnswers: unknown[] = []
    let answer!: () => void
    const host: AgentHost = {
      ...inner,
      asksPermissions: true,
      async start(entry, onEvent) {
        const started = await inner.start(entry, (event) => {
          onEvent(event)
          if (event.type !== 'line' || !event.line.includes('session/request_permission')) return
          const { id } = JSON.parse(event.line) as { id: unknown }
          answer = () => {
            const outcome = { outcome: 'selected', optionId: 'no' }
            started.send(JSON.stringify({ jsonrpc: '2.0', id, result: { outcome } }))
            onEvent({ type: 'answered', id })
          }
        })
        return {
          ...started,
          send(line) {
            if (line.includes('"outcome"')) pageAnswers.push(JSON.parse(line))
            else started.send(line)
          },
        }
      },
    }
    const { session } = await open('fake', host)
    const done = session.send({ text: 'permission Edit the heading' })
    await vi.waitFor(() => expect(session.snapshot.confirm).toBeTruthy())
    expect(session.snapshot.confirm).toEqual({
      id: expect.any(String),
      tool: 'Edit the heading',
      notice: null,
      inDialog: true,
    })
    session.confirm(session.snapshot.confirm!.id, true)
    expect(session.snapshot.confirm).toBeTruthy()
    answer()
    expect((await done).text).toBe('denied')
    expect(session.snapshot.confirm).toBeNull()
    expect(pageAnswers).toEqual([])
  })

  it('acp session stop cancels the prompt and answers a waiting permission cancelled', async () => {
    const { session } = await open('fake')
    const waiting = session.send({ text: 'wait' })
    await vi.waitFor(() => expect(session.snapshot.status).toBe('running'))
    await session.stop()
    expect(await waiting).toMatchObject({ outcome: 'canceled' })
    expect(session.snapshot.stopped).toBe(true)

    const logDir = mkdtempSync(join(tmpdir(), 'acp-session-'))
    onTestFinished(() => rmSync(logDir, { recursive: true, force: true }))
    const log = join(logDir, 'log.jsonl')
    process.env.FAKE_ACP_LOG = log
    const logged = await open('fake')
    const asking = logged.session.send({ text: 'permission Delete everything' })
    await vi.waitFor(() => expect(logged.session.snapshot.confirm).toBeTruthy())
    await logged.session.deactivate()
    delete process.env.FAKE_ACP_LOG
    expect((await asking).outcome).toBe('canceled')
    expect(logged.session.snapshot.confirm).toBeNull()
    const received = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(received).toContainEqual(
      expect.objectContaining({ result: { outcome: { outcome: 'cancelled' } } }),
    )
    expect(received.some((m: { method?: string }) => m.method === 'session/cancel')).toBe(true)

    // an agent that ignores session/cancel is stopped after the limit
    const stopped = vi.fn()
    let onEvent!: (event: AgentHostEvent) => void
    const deaf: AgentHost = {
      probe: async () => ({ enabled: true, found: [{ entry: 'custom', path: '/x' }], mcp: true }),
      async start(_entry, listen) {
        onEvent = listen
        return {
          cwd: '/w',
          mcp: TEST_MCP,
          send(line) {
            const msg = JSON.parse(line) as { id?: number; method: string }
            const answer = (result: unknown) =>
              queueMicrotask(() =>
                onEvent({
                  type: 'line',
                  line: JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }),
                }),
              )
            if (msg.method === 'initialize') answer({ protocolVersion: 1, authMethods: [] })
            if (msg.method === 'session/new') answer({ sessionId: 's1' })
          },
          stop() {
            stopped()
            queueMicrotask(() => onEvent({ type: 'exit', code: null, reason: 'stopped' }))
          },
        }
      },
    }
    const other = await open('deaf', deaf, { stopMs: 30 })
    const hanging = other.session.send({ text: 'anything' })
    await vi.waitFor(() => expect(other.session.snapshot.status).toBe('running'))
    await other.session.stop()
    expect(stopped).toHaveBeenCalledOnce()
    expect((await hanging).outcome).toBe('canceled')
  })

  it('acp session reports a missing command, a failed login and an agent that exits', async () => {
    const problem = (session: AgentSession) => session.snapshot.acp?.problem
    const none = await open('fake', null)
    await none.session.send({ text: 'hi' })
    expect(problem(none.session)).toBe('no-host')

    const missing = await open('missing-agent')
    await missing.session.send({ text: 'hi' })
    expect(problem(missing.session)).toBe('not-found')
    expect(missing.session.snapshot.error).toBe(
      'The agent’s command was not found on this computer.',
    )

    const login = await open('fake --auth --auth-fails')
    await login.session.send({ text: 'hi' })
    expect(problem(login.session)).toBe('login')
    const note = login.session.snapshot.displayMessages!.at(-1)!
    expect(note).toMatchObject({ role: 'note', note: 'failed', acp: { problem: 'login' } })

    const exits = await open('fake')
    const result = await exits.session.send({ text: 'say bye\nexit 2' })
    expect(result.outcome).toBe('error')
    expect(problem(exits.session)).toBe('exited')
    // the next Send starts the agent again
    expect((await exits.session.send({ text: 'say back' })).text).toBe('back')

    const early = await open('fake --exit-at-start')
    await early.session.send({ text: 'hi' })
    expect(problem(early.session)).toBe('start')

    const noConnector = await open('fake', nodeAgentHost({ mcp: null }))
    await noConnector.session.send({ text: 'hi' })
    expect(problem(noConnector.session)).toBe('no-connector')

    const refused = await open('fake')
    await refused.session.send({ text: 'stop refusal' })
    expect(problem(refused.session)).toBe('refused')

    // switched off, or the agent not ticked: the host refuses it
    const off = await open('fake', nodeAgentHost(), {}, 'codex')
    await off.session.send({ text: 'hi' })
    expect(problem(off.session)).toBe('off')
  })

  it('acp session starts the agent only on Send and stops it on dispose', async () => {
    const host = nodeAgentHost()
    const { session } = await open('fake', host)
    // marked, so its run does not hold the tab against its own live tools
    expect(session.local).toBe(true)
    await session.inspect()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(host.started).toHaveLength(0)
    await session.send({ text: 'say one' })
    await session.send({ text: 'say two' })
    expect(host.started).toHaveLength(1)
    expect(host.running()).toBe(1)
    await session.dispose()
    expect(session.snapshot.status).toBe('disposed')
    await vi.waitFor(() => expect(host.running()).toBe(0))
    // a provider change stops it as well
    const again = await open('fake', host)
    await again.session.send({ text: 'say three' })
    expect(host.running()).toBe(1)
    await forgetConfiguration()
    await vi.waitFor(() => expect(host.running()).toBe(0))
  })

  it("acp session never shows the agent's stderr or error text", async () => {
    const { session, seen } = await open('fake --stderr --auth --auth-fails')
    await session.send({ text: 'hi' })
    const failing = await open('fake --stderr')
    await failing.session.send({ text: 'mcp live_connect {}' })
    const all = JSON.stringify([...seen, ...failing.seen])
    expect(all).not.toContain('sk-fake')
    expect(all).not.toContain('Authentication')
  })
})
