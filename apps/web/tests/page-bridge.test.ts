// SPDX-License-Identifier: Apache-2.0
// The page side of the browser bridge (docs/spec/browser-bridge.md, Page side): sessions,
// approval, calls through a fake control, Disconnect, and hop D with a fake content script
// over a fake window's messages.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  PAGE_MARK as PROTOCOL_PAGE_MARK,
  PROTOCOL_VERSION,
  parseMessage,
  type BridgeMessage,
  type EndpointKind,
  type ParseResult,
} from '@gladoffice/bridge-protocol'
import type { Json, WorkspaceControl } from '../src/control'
import {
  createDesktopTransport,
  createPageBridge,
  createWindowTransport,
  type BridgeTransport,
  type PageBridge,
  type PageBridgeOptions,
} from '../src/page-bridge'
import {
  PAGE_MARK,
  listenForBridge,
  listenForDesktopBridge,
  type ListenerEvent,
} from '../src/page-bridge-listener'

// ---- doubles ----

/** The seam's test double: what a Tauri IPC transport does, in memory. */
function memoryTransport(kind: EndpointKind = 'web') {
  let receive: ((result: ParseResult) => void) | undefined
  const sent: BridgeMessage[] = []
  const transport: BridgeTransport & {
    sent: BridgeMessage[]
    deliver(fields: Record<string, unknown>): void
  } = {
    kind,
    sent,
    send: (msg) => void sent.push(structuredClone(msg)),
    listen: (receiver) => void (receive = receiver),
    deliver: (fields) => receive?.(parseMessage({ v: 1, ...fields })),
  }
  return transport
}

/** A workspace control whose `slow` tool waits until its signal aborts. */
function fakeControl() {
  const control = {
    version: 1 as const,
    listTools: () => ({
      version: 1 as const,
      tools: [
        {
          name: 'tabs_list',
          description: 'List the tabs.',
          inputSchema: { type: 'object', properties: {} },
          effect: 'read' as const,
        },
      ],
    }),
    call: vi.fn(
      (tool: string, input: unknown, options: { signal?: AbortSignal } = {}) =>
        new Promise<{ ok: true; value: Json } | { ok: false; code: 'stale'; message: string }>(
          (resolve) => {
            if (tool !== 'slow') return resolve({ ok: true, value: { tool, input: input as Json } })
            options.signal?.addEventListener('abort', () =>
              resolve({ ok: false, code: 'stale', message: 'The request was canceled.' }),
            )
          },
        ),
    ),
    endRuns: vi.fn(async () => undefined),
  }
  return control
}

/** The user's prompt: each question waits until the test answers it. */
function fakeUser() {
  const questions: {
    name: string
    signal: AbortSignal
    answer(allowed: boolean): void
  }[] = []
  return {
    questions,
    ask: vi.fn(
      (name: string, signal: AbortSignal) =>
        new Promise<boolean>((resolve) => questions.push({ name, signal, answer: resolve })),
    ),
  }
}

function setup(kind: EndpointKind = 'web', failures = 0, extra: Partial<PageBridgeOptions> = {}) {
  const transport = memoryTransport(kind)
  const user = fakeUser()
  const controls: ReturnType<typeof fakeControl>[] = []
  /** the token each control was created with */
  const tokens: (string | undefined)[] = []
  const clients: string[][] = []
  const bridge: PageBridge = createPageBridge({
    ...extra,
    transport,
    version: '1.2.3',
    controlVersion: 1,
    createControl: (token) => {
      // a page still loading its modules cannot create the control yet
      if (failures-- > 0) throw new Error('Failed to fetch dynamically imported module')
      const control = fakeControl()
      controls.push(control)
      tokens.push(token)
      return control as unknown as WorkspaceControl
    },
    ask: user.ask,
    onClients: (names, finishing) => {
      clients.push(names)
      extra.onClients?.(names, finishing)
    },
  })
  /** The messages sent to one session (undefined: the default one). */
  const to = (session?: string) =>
    transport.sent.filter((msg) => msg.session === session) as unknown as Record<string, unknown>[]
  return { transport, user, controls, tokens, clients, bridge, to }
}

const hello = (session: string | undefined, name: string, id = 'h', token?: string) => ({
  type: 'hello',
  id,
  client: { name, version: '1', ...(token ? { token } : {}) },
  ...(session ? { session } : {}),
})
const welcome = (session?: string, id = 'h') => ({
  v: 1,
  type: 'welcome',
  id,
  app: { kind: 'web', version: '1.2.3', controlVersion: 1 },
  ...(session ? { session } : {}),
})

// ---- the bridge ----

describe('page bridge', () => {
  it('page bridge asks once per client name and welcomes it again without asking', async () => {
    const { transport, user, to, clients } = setup()
    transport.deliver(hello('s1', 'Claude Code'))
    transport.deliver(hello('s2', 'Claude Code'))
    // another name waits until the open prompt is answered
    transport.deliver(hello('s3', 'Codex'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    expect(user.questions[0]!.name).toBe('Claude Code')
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(user.questions).toHaveLength(2))
    expect(to('s1')).toEqual([welcome('s1')])
    expect(to('s2')).toEqual([welcome('s2')])
    expect(clients.at(-1)).toEqual(['Claude Code'])
    expect(user.questions[1]!.name).toBe('Codex')
    user.questions[1]!.answer(false)
    await vi.waitFor(() =>
      expect(to('s3')).toEqual([
        { v: 1, type: 'denied', id: 'h', session: 's3', reason: 'declined' },
      ]),
    )
    // remembered for this page load, both ways
    transport.deliver(hello('s4', 'Claude Code', 'again'))
    transport.deliver(hello('s5', 'Codex', 'again'))
    await vi.waitFor(() => expect(to('s4')).toEqual([welcome('s4', 'again')]))
    await vi.waitFor(() => expect(to('s5')).toHaveLength(1))
    expect(to('s5')[0]).toMatchObject({ type: 'denied', reason: 'declined' })
    expect(user.ask).toHaveBeenCalledTimes(2)
  })

  it('page bridge gives each control the token of its client, and none to a client without one', async () => {
    const { transport, user, to, tokens } = setup()
    const sessions = [
      ['s1', 'gladoffice CLI'],
      ['s2', 'gladoffice CLI'],
      ['s3', undefined],
    ] as const
    for (const [session, token] of sessions) {
      transport.deliver(hello(session, 'CLI', 'h', token))
      transport.deliver({ type: 'list_tools', id: 'l', session })
      if (session === 's1') {
        await vi.waitFor(() => expect(user.questions).toHaveLength(1))
        user.questions[0]!.answer(true)
        await vi.waitFor(() => expect(to('s1')).toHaveLength(1))
        transport.deliver({ type: 'list_tools', id: 'l2', session })
      }
      await vi.waitFor(() => expect(to(session).some((msg) => msg.type === 'tools')).toBe(true))
    }
    expect(tokens).toEqual(['gladoffice CLI', 'gladoffice CLI', undefined])
  })

  it('page bridge answers open_check without a welcome and reveals only that path', async () => {
    const tabs = [
      { tabId: 't1', title: 'Report.docx', dirty: true, path: '/home/u/Report.docx' },
      { tabId: 't2', title: 'Other.docx', dirty: false, path: '/home/u/Other.docx' },
      { tabId: 't3', title: 'Untitled', dirty: false },
    ]
    const { transport, user, to, controls } = setup('web', 0, { tabPaths: () => tabs })
    transport.deliver({ type: 'open_check', id: 'o1', path: '/home/u/Report.docx', session: 's1' })
    transport.deliver({
      type: 'open_check',
      id: 'o2',
      path: '/home/u/none.docx',
      session: 's2',
      pageId: '7',
    })
    // only the tab holding that path, without its path or anything else; nobody is asked
    expect(to('s1')).toEqual([
      {
        v: 1,
        type: 'open_status',
        id: 'o1',
        session: 's1',
        open: [{ pageId: 'page', tabId: 't1', title: 'Report.docx', dirty: true }],
      },
    ])
    expect(to('s2')).toEqual([{ v: 1, type: 'open_status', id: 'o2', session: 's2', open: [] }])
    expect(user.ask).not.toHaveBeenCalled()
    expect(controls).toHaveLength(0)
    // case is ignored only where the file system ignores it
    transport.deliver({ type: 'open_check', id: 'o3', path: '/HOME/u/report.DOCX', session: 's3' })
    expect(to('s3')[0]).toMatchObject({ open: [] })
    const caseless = setup('desktop', 0, { tabPaths: () => tabs, caselessPaths: true })
    caseless.transport.deliver({ type: 'open_check', id: 'o4', path: '/HOME/u/report.DOCX' })
    expect(caseless.to()[0]).toMatchObject({ open: [{ tabId: 't1' }] })
  })

  it('page bridge answers calls through the control and cancels them', async () => {
    const { transport, user, to, controls } = setup()
    transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to('s1')).toHaveLength(1))

    transport.deliver({ type: 'list_tools', id: 't', session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(2))
    expect(to('s1')[1]).toEqual({
      v: 1,
      type: 'tools',
      id: 't',
      session: 's1',
      ...fakeControl().listTools(),
    })

    transport.deliver({ type: 'call', id: 'c1', tool: 'tabs_list', input: { a: 1 }, session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(3))
    expect(to('s1')[2]).toEqual({
      v: 1,
      type: 'result',
      id: 'c1',
      session: 's1',
      reply: { ok: true, value: { tool: 'tabs_list', input: { a: 1 } } },
    })

    transport.deliver({ type: 'call', id: 'c2', tool: 'slow', input: {}, session: 's1' })
    await vi.waitFor(() => expect(controls[0]!.call).toHaveBeenCalledTimes(2))
    // a second pending call with the same id is refused, the first keeps running
    transport.deliver({ type: 'call', id: 'c2', tool: 'slow', input: {}, session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(4))
    expect(to('s1')[3]).toMatchObject({ type: 'result', id: 'c2', reply: { code: 'invalid' } })
    const signal = controls[0]!.call.mock.calls[1]![2]!.signal!
    expect(signal.aborted).toBe(false)
    transport.deliver({ type: 'cancel', id: 'c2', session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(5))
    expect(signal.aborted).toBe(true)
    expect(to('s1')[4]).toMatchObject({
      type: 'result',
      id: 'c2',
      reply: { ok: false, code: 'stale' },
    })
    // one control for the session, its runs still going
    expect(controls).toHaveLength(1)
    expect(controls[0]!.endRuns).not.toHaveBeenCalled()
  })

  it('page bridge refuses calls from a session it has not welcomed', async () => {
    const { transport, user, to, controls } = setup()
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's1' })
    transport.deliver({ type: 'list_tools', id: 't', session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(2))
    expect(to('s1')[0]).toMatchObject({
      type: 'result',
      id: 'c',
      reply: { ok: false, code: 'forbidden' },
    })
    expect(to('s1')[1]).toEqual({
      v: 1,
      type: 'denied',
      id: 't',
      session: 's1',
      reason: 'not-welcomed',
    })

    // still waiting for the user: refused as well
    transport.deliver(hello('s2', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's2' })
    await vi.waitFor(() => expect(to('s2')).toHaveLength(1))
    expect(to('s2')[0]).toMatchObject({ reply: { code: 'forbidden' } })
    // declined
    user.questions[0]!.answer(false)
    await vi.waitFor(() => expect(to('s2')).toHaveLength(2))
    transport.deliver({ type: 'call', id: 'd', tool: 'tabs_list', input: {}, session: 's2' })
    await vi.waitFor(() => expect(to('s2')).toHaveLength(3))
    expect(to('s2')[2]).toMatchObject({ id: 'd', reply: { code: 'forbidden' } })
    expect(controls).toHaveLength(0)
  })

  it('page bridge creates the control again once before it answers control-unavailable', async () => {
    for (const [failures, answer] of [
      [1, 'tools'],
      [2, 'denied'],
    ] as const) {
      const { transport, user, to } = setup('web', failures)
      transport.deliver(hello('s1', 'Claude Code'))
      await vi.waitFor(() => expect(user.questions).toHaveLength(1))
      user.questions[0]!.answer(true)
      await vi.waitFor(() => expect(to('s1')).toHaveLength(1))
      transport.deliver({ type: 'list_tools', id: 't', session: 's1' })
      await vi.waitFor(() => expect(to('s1')).toHaveLength(2), { timeout: 3000 })
      expect(to('s1')[1]).toMatchObject({ type: answer, id: 't' })
      if (answer === 'denied') expect(to('s1')[1]).toMatchObject({ reason: 'control-unavailable' })
    }
  })

  it('approvals last the page load: a new page asks again, and disconnect forgets them', async () => {
    const first = setup()
    first.transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() => expect(first.user.questions).toHaveLength(1))
    first.user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(first.to('s1')).toEqual([welcome('s1')]))
    first.bridge.disconnect()
    first.transport.deliver(hello('s2', 'Claude Code'))
    await vi.waitFor(() => expect(first.user.questions).toHaveLength(2))
    // the page reloads: nothing was kept
    const second = setup()
    second.transport.deliver(hello('s3', 'Claude Code'))
    await vi.waitFor(() => expect(second.user.questions).toHaveLength(1))
    second.user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(second.to('s3')).toEqual([welcome('s3')]))
    // pagehide, then a back/forward-cache restore of the same page: asked again
    second.bridge.close()
    second.transport.deliver(hello('s4', 'Claude Code'))
    await vi.waitFor(() => expect(second.user.questions).toHaveLength(2))
  })

  it("page bridge refuses outside clients while this app's AI is in use, and allowing one chooses the outside AI", async () => {
    let app = true
    const onAllowed = vi.fn(() => void (app = false))
    const { transport, user, to } = setup('web', 0, {
      refuses: () => app,
      onAllowed,
      panelRuns: { welcomes: (client) => client.token, onEnd: () => undefined },
    })
    transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() =>
      expect(to('s1')).toEqual([
        { v: 1, type: 'denied', id: 'h', session: 's1', reason: 'in-app-ai' },
      ]),
    )
    expect(user.ask).not.toHaveBeenCalled()
    // the AI panel's own agent is this app's AI
    transport.deliver({
      ...hello('s2', 'GladOffice AI panel'),
      client: { name: 'p', version: '1', token: 't' },
    })
    await vi.waitFor(() => expect(to('s2')).toEqual([welcome('s2')]))
    expect(onAllowed).not.toHaveBeenCalled()
    // with no AI in use the user is asked, and Allow makes the outside AI the one in use
    app = false
    transport.deliver(hello('s3', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to('s3')).toEqual([welcome('s3')]))
    expect(onAllowed).toHaveBeenCalledTimes(1)
  })

  it("choosing this app's AI lets a dispatched call finish, then closes the session", async () => {
    let finish!: () => void
    let finishing = false
    const { transport, user, to, controls, bridge } = setup('web', 0, {
      onClients: (_names, now) => void (finishing = now),
    })
    transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to('s1')).toHaveLength(1))
    transport.deliver({ type: 'list_tools', id: 't', session: 's1' })
    await vi.waitFor(() => expect(controls).toHaveLength(1))
    controls[0]!.call.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({ ok: true, value: 'done' }))),
    )
    transport.deliver({ type: 'call', id: 'c1', tool: 'edit', input: {}, session: 's1' })
    await vi.waitFor(() => expect(controls[0]!.call).toHaveBeenCalledTimes(1))

    bridge.release('in-app-ai')
    // the shell keeps this app's AI closed until the last call is answered
    expect(finishing).toBe(true)
    transport.deliver({ type: 'call', id: 'c2', tool: 'edit', input: {}, session: 's1' })
    await vi.waitFor(() =>
      expect(to('s1').at(-1)).toMatchObject({ id: 'c2', reply: { code: 'forbidden' } }),
    )
    expect(controls[0]!.call).toHaveBeenCalledTimes(1)
    expect(controls[0]!.call.mock.calls[0]![2]!.signal!.aborted).toBe(false)
    finish()
    await vi.waitFor(() =>
      expect(to('s1').slice(-2)).toEqual([
        { v: 1, type: 'result', id: 'c1', session: 's1', reply: { ok: true, value: 'done' } },
        { v: 1, type: 'bye', reason: 'in-app-ai', session: 's1' },
      ]),
    )
    expect(finishing).toBe(false)
    await vi.waitFor(() => expect(controls[0]!.endRuns).toHaveBeenCalledTimes(1))
  })

  it('a released call keeps the bridge finishing until it settles, even after Disconnect', async () => {
    let finish!: () => void
    let finishing = false
    const { transport, user, to, controls, bridge } = setup('web', 0, {
      onClients: (_names, now) => void (finishing = now),
    })
    transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to('s1')).toHaveLength(1))
    transport.deliver({ type: 'list_tools', id: 't', session: 's1' })
    await vi.waitFor(() => expect(controls).toHaveLength(1))
    // a download that does not stop on the abort signal
    controls[0]!.call.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({ ok: true, value: 'done' }))),
    )
    transport.deliver({ type: 'call', id: 'c1', tool: 'open', input: {}, session: 's1' })
    await vi.waitFor(() => expect(controls[0]!.call).toHaveBeenCalledTimes(1))
    // Disconnect first, then the switch: both let the call settle before this app's AI may send
    bridge.disconnect()
    expect(finishing).toBe(true)
    bridge.release('in-app-ai')
    bridge.release('in-app-ai')
    expect(finishing).toBe(true)
    finish()
    await vi.waitFor(() => expect(finishing).toBe(false))
  })

  it("a client's own bye during a long call keeps the bridge finishing until the call settles", async () => {
    let finish!: () => void
    let finishing = false
    const { transport, user, to, controls } = setup('web', 0, {
      onClients: (_names, now) => void (finishing = now),
    })
    transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to('s1')).toHaveLength(1))
    transport.deliver({ type: 'list_tools', id: 't', session: 's1' })
    await vi.waitFor(() => expect(controls).toHaveLength(1))
    controls[0]!.call.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({ ok: true, value: 'done' }))),
    )
    transport.deliver({ type: 'call', id: 'c1', tool: 'open', input: {}, session: 's1' })
    await vi.waitFor(() => expect(controls[0]!.call).toHaveBeenCalledTimes(1))
    transport.deliver({ type: 'bye', reason: 'done', session: 's1' })
    expect(finishing).toBe(true)
    finish()
    await vi.waitFor(() => expect(finishing).toBe(false))
  })

  it('page bridge answers open_check whatever AI is in use', () => {
    const { transport, to } = setup('web', 0, {
      refuses: () => true,
      tabPaths: () => [{ tabId: 't1', title: 'A.docx', dirty: false, path: '/a.docx' }],
    })
    transport.deliver({ type: 'open_check', id: 'o', path: '/a.docx', session: 's1' })
    expect(to('s1')[0]).toMatchObject({ type: 'open_status', open: [{ tabId: 't1' }] })
  })

  it('disconnect sends bye to every session and ends their runs', async () => {
    const { transport, user, to, controls, clients, bridge } = setup()
    transport.deliver(hello('s1', 'Claude Code'))
    transport.deliver(hello('s2', 'Codex'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(user.questions).toHaveLength(2))
    user.questions[1]!.answer(true)
    await vi.waitFor(() => expect(clients.at(-1)).toEqual(['Claude Code', 'Codex']))
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's1' })
    transport.deliver({ type: 'call', id: 'slow', tool: 'slow', input: {}, session: 's2' })
    await vi.waitFor(() => expect(controls).toHaveLength(2))
    await vi.waitFor(() => expect(controls[1]!.call).toHaveBeenCalled())
    const pending = controls[1]!.call.mock.calls[0]![2]!.signal!

    bridge.disconnect()
    expect(to('s1').at(-1)).toEqual({ v: 1, type: 'bye', reason: 'disconnect', session: 's1' })
    expect(to('s2').at(-1)).toEqual({ v: 1, type: 'bye', reason: 'disconnect', session: 's2' })
    expect(pending.aborted).toBe(true)
    await vi.waitFor(() => {
      expect(controls[0]!.endRuns).toHaveBeenCalledTimes(1)
      expect(controls[1]!.endRuns).toHaveBeenCalledTimes(1)
    })
    expect(clients.at(-1)).toEqual([])
    // the aborted call's result does not follow the bye
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(to('s2').at(-1)).toMatchObject({ type: 'bye' })
    // the answers are forgotten: the same client is asked again
    transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(3))
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's1' })
    await vi.waitFor(() => expect(to('s1').at(-1)).toMatchObject({ reply: { code: 'forbidden' } }))
  })

  it('page bridge keeps the runs of several sessions apart', async () => {
    const { transport, user, to, controls, clients } = setup()
    transport.deliver(hello('s1', 'Claude Code'))
    transport.deliver(hello('s2', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to('s2')).toHaveLength(1))
    transport.deliver({ type: 'call', id: 'a', tool: 'tabs_list', input: {}, session: 's1' })
    transport.deliver({ type: 'call', id: 'b', tool: 'slow', input: {}, session: 's1' })
    transport.deliver({ type: 'call', id: 'a', tool: 'tabs_list', input: {}, session: 's2' })
    await vi.waitFor(() => expect(to('s2')).toHaveLength(2))
    expect(controls).toHaveLength(2)
    const [first, second] = controls as [
      ReturnType<typeof fakeControl>,
      ReturnType<typeof fakeControl>,
    ]
    await vi.waitFor(() => expect(first.call).toHaveBeenCalledTimes(2))
    const pending = first.call.mock.calls[1]![2]!.signal!

    transport.deliver({ type: 'bye', reason: 'closed', session: 's1' })
    await vi.waitFor(() => expect(first.endRuns).toHaveBeenCalledTimes(1))
    expect(pending.aborted).toBe(true)
    expect(second.endRuns).not.toHaveBeenCalled()
    // one name connected through s2 still
    expect(clients.at(-1)).toEqual(['Claude Code'])
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's2' })
    await vi.waitFor(() => expect(to('s2')).toHaveLength(3))
    expect(to('s2')[2]).toMatchObject({ id: 'c', reply: { ok: true } })
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's1' })
    await vi.waitFor(() =>
      expect(to('s1').at(-1)).toMatchObject({ id: 'c', reply: { code: 'forbidden' } }),
    )
    transport.deliver({ type: 'bye', reason: 'closed', session: 's2' })
    await vi.waitFor(() => expect(clients.at(-1)).toEqual([]))
  })

  it('page bridge asks for a waiting name once and closes the prompt when its clients leave', async () => {
    const { transport, user, to } = setup()
    transport.deliver(hello('s1', 'Claude Code'))
    transport.deliver(hello('s2', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    const { signal } = user.questions[0]!
    transport.deliver({ type: 'bye', reason: 'closed', session: 's1' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(signal.aborted).toBe(false)
    transport.deliver({ type: 'bye', reason: 'closed', session: 's2' })
    expect(signal.aborted).toBe(true)
    // a late answer of the closed prompt is neither sent nor remembered
    user.questions[0]!.answer(true)
    transport.deliver(hello('s3', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(2))
    expect(to('s1')).toEqual([])
    expect(to('s2')).toEqual([])
    user.questions[1]!.answer(true)
    await vi.waitFor(() => expect(to('s3')).toEqual([welcome('s3')]))
  })

  it('page bridge answers malformed messages and ends a session on another version', async () => {
    const { transport, user, to, controls } = setup()
    transport.deliver(hello('s1', 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to('s1')).toHaveLength(1))
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(2))

    // a call without a tool: an invalid result; other garbage: nothing
    transport.deliver({ type: 'call', id: 'bad', input: {}, session: 's1' })
    transport.deliver({ type: 'nonsense', session: 's1' })
    transport.deliver({ type: 'welcome', session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(3))
    expect(to('s1')[2]).toMatchObject({ type: 'result', id: 'bad', reply: { code: 'invalid' } })

    // another protocol version: bye, and the session is over
    transport.deliver({ v: 2, type: 'list_tools', session: 's1' })
    expect(to('s1').at(-1)).toEqual({
      v: 1,
      type: 'bye',
      reason: 'unsupported-version',
      session: 's1',
    })
    await vi.waitFor(() => expect(controls[0]!.endRuns).toHaveBeenCalledTimes(1))
    expect(to('s1')).toHaveLength(4)
  })

  it("page bridge welcomes the AI panel's own agent without asking only with its run's token and ends it with the run", async () => {
    const live = new Set(['t1'])
    let ended!: (token: string) => void
    const { transport, user, to, controls } = setup('web', 0, {
      panelRuns: {
        welcomes: (client) =>
          client.name === 'GladOffice AI panel' && client.token && live.has(client.token)
            ? client.token
            : undefined,
        onEnd: (listener) => void (ended = listener),
      },
    })
    const panel = (session: string, token?: string) => ({
      ...hello(session, 'GladOffice AI panel'),
      client: { name: 'GladOffice AI panel', version: '1', ...(token ? { token } : {}) },
    })
    transport.deliver(panel('s1', 't1'))
    await vi.waitFor(() => expect(to('s1')).toEqual([welcome('s1')]))
    expect(user.ask).not.toHaveBeenCalled()
    // the public name without the run's token is asked like any other client
    transport.deliver(panel('s2'))
    transport.deliver(panel('s3', 'forged'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(false)
    await vi.waitFor(() => expect(to('s3')).toHaveLength(1))
    expect(to('s2')).toEqual([{ v: 1, type: 'denied', id: 'h', reason: 'declined', session: 's2' }])
    // s1 works, until its run ends: then it gets bye and its runs end
    transport.deliver({ type: 'list_tools', id: 'l', session: 's1' })
    await vi.waitFor(() => expect(to('s1')).toHaveLength(2))
    live.delete('t1')
    ended('t1')
    expect(to('s1').at(-1)).toEqual({ v: 1, type: 'bye', reason: 'agent-ended', session: 's1' })
    await vi.waitFor(() => expect(controls[0]!.endRuns).toHaveBeenCalledTimes(1))
    transport.deliver({ type: 'list_tools', id: 'l2', session: 's1' })
    await vi.waitFor(() =>
      expect(to('s1').at(-1)).toMatchObject({ type: 'denied', reason: 'not-welcomed' }),
    )
    // another run's end touches nothing
    ended('t9')
    expect(transport.sent.filter((m) => m.type === 'bye')).toHaveLength(1)
  })

  it('page bridge welcomes a desktop client over a transport without session ids', async () => {
    const { transport, user, to } = setup('desktop')
    transport.deliver(hello(undefined, 'Claude Code'))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(to()).toHaveLength(1))
    expect(to()[0]).toEqual({
      v: 1,
      type: 'welcome',
      id: 'h',
      app: { kind: 'desktop', version: '1.2.3', controlVersion: 1 },
    })
    transport.deliver({ type: 'call', id: 'c', tool: 'tabs_list', input: {} })
    await vi.waitFor(() => expect(to()).toHaveLength(2))
    expect(to()[1]).toEqual({
      v: 1,
      type: 'result',
      id: 'c',
      reply: { ok: true, value: { tool: 'tabs_list', input: {} } },
    })
    expect(transport.sent.every((msg) => !('session' in msg))).toBe(true)
  })
})

// ---- hop D ----

/** A window whose `postMessage` reaches its own listeners, as a browser does. */
function fakeWindow(origin = 'https://gladoffice.com') {
  const listeners = new Set<(event: ListenerEvent) => void>()
  const win = {
    location: { origin },
    addEventListener: (_type: 'message', listener: (event: ListenerEvent) => void) =>
      void listeners.add(listener),
    postMessage(data: unknown, targetOrigin: string) {
      if (targetOrigin !== origin) return
      const event = { source: win, origin, data: structuredClone(data) }
      setTimeout(() => listeners.forEach((listener) => listener(event)))
    },
    /** A message from somewhere else: another window or origin. */
    dispatch: (event: ListenerEvent) => listeners.forEach((listener) => listener(event)),
  }
  return win
}

/** The extension's content script on that window: what it posts and what it reads. */
function fakeContentScript(win: ReturnType<typeof fakeWindow>) {
  const received: Record<string, unknown>[] = []
  win.addEventListener('message', (event) => {
    const data = event.data as { gladofficeBridge?: number; dir?: string; msg?: unknown }
    if (event.source === win && data?.gladofficeBridge === 1 && data.dir === 'to-ext')
      received.push(data.msg as Record<string, unknown>)
  })
  return {
    received,
    send: (msg: Record<string, unknown>) =>
      win.postMessage(
        { gladofficeBridge: 1, dir: 'to-page', msg: { v: 1, ...msg } },
        win.location.origin,
      ),
  }
}

function windowBridge(win: ReturnType<typeof fakeWindow>) {
  const controls: ReturnType<typeof fakeControl>[] = []
  const load = vi.fn(async () => {
    // a dynamic import takes a while: envelopes queue meanwhile
    await new Promise((resolve) => setTimeout(resolve, 20))
    const transport = createWindowTransport(win)
    createPageBridge({
      transport,
      version: '1.2.3',
      controlVersion: 1,
      createControl: () => {
        const control = fakeControl()
        controls.push(control)
        return control as unknown as WorkspaceControl
      },
      ask: async () => true,
      onClients: () => undefined,
    })
    return transport.deliver
  })
  listenForBridge(win, load)
  return { load, controls }
}

describe('page listener', () => {
  it('the page listens before its first await, so it hears the content script ext_ready', () => {
    // the content script says ext_ready once, at document_idle, which a module's first
    // await lets pass; a page that missed it never offers the extension's local agents
    const main = readFileSync(resolve(__dirname, '../src/main.ts'), 'utf8')
    const listen = main.indexOf('listenForBridge(window')
    expect(listen).toBeGreaterThan(-1)
    expect(listen).toBeLessThan(main.search(/^[^/\n]*\bawait\b/m))
  })

  it('page listener announces page_ready, answers ext_ready and loads the bridge on the first message', async () => {
    expect(PAGE_MARK).toBe(PROTOCOL_PAGE_MARK)
    expect(PROTOCOL_VERSION).toBe(1)
    const win = fakeWindow()
    const script = fakeContentScript(win)
    const { load } = windowBridge(win)
    await vi.waitFor(() => expect(script.received).toEqual([{ v: 1, type: 'page_ready' }]))
    expect(parseMessage(script.received[0]).ok).toBe(true)
    script.send({ type: 'ext_ready' })
    await vi.waitFor(() => expect(script.received).toHaveLength(2))
    expect(script.received[1]).toEqual({ v: 1, type: 'page_ready' })
    expect(load).not.toHaveBeenCalled()

    // envelopes that arrive while the bridge loads wait for it, in order
    script.send({
      type: 'hello',
      id: 'h',
      session: 's1',
      client: { name: 'Claude Code', version: '1' },
    })
    script.send({ type: 'list_tools', id: 't', session: 's1' })
    script.send({ type: 'call', id: 'c', tool: 'tabs_list', input: {}, session: 's1' })
    await vi.waitFor(() => expect(script.received).toHaveLength(5))
    expect(load).toHaveBeenCalledTimes(1)
    // the queued list_tools and call came before the welcome: refused, then the welcome
    expect(
      script.received
        .slice(2)
        .map((msg) => msg.type)
        .sort(),
    ).toEqual(['denied', 'result', 'welcome'])
    script.send({ type: 'call', id: 'd', tool: 'tabs_list', input: {}, session: 's1' })
    await vi.waitFor(() => expect(script.received).toHaveLength(6))
    expect(script.received[5]).toMatchObject({
      type: 'result',
      id: 'd',
      session: 's1',
      reply: { ok: true },
    })
    // ext_ready is still answered once the bridge runs
    script.send({ type: 'ext_ready' })
    await vi.waitFor(() => expect(script.received).toHaveLength(7))
    expect(script.received[6]).toEqual({ v: 1, type: 'page_ready' })
  })

  it("page listener ignores another window, another origin and the page's own envelopes", async () => {
    const win = fakeWindow()
    const script = fakeContentScript(win)
    const { load } = windowBridge(win)
    const envelope = {
      gladofficeBridge: 1,
      dir: 'to-page',
      msg: { v: 1, type: 'hello', id: 'h', client: { name: 'Evil', version: '1' } },
    }
    win.dispatch({ source: {}, origin: win.location.origin, data: envelope })
    win.dispatch({ source: win, origin: 'https://evil.example', data: envelope })
    win.dispatch({ source: null, origin: 'null', data: envelope })
    win.postMessage({ ...envelope, dir: 'to-ext' }, win.location.origin)
    win.postMessage({ ...envelope, gladofficeBridge: 2 }, win.location.origin)
    win.postMessage(envelope.msg, win.location.origin)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(load).not.toHaveBeenCalled()

    // once loaded, the window transport checks every envelope again
    script.send({ type: 'hello', id: 'h', client: { name: 'Claude Code', version: '1' } })
    await vi.waitFor(() => expect(script.received.at(-1)).toMatchObject({ type: 'welcome' }))
    const transport = createWindowTransport(win)
    const receive = vi.fn()
    transport.listen(receive)
    transport.deliver({ source: {}, origin: win.location.origin, data: envelope })
    transport.deliver({ source: win, origin: 'https://evil.example', data: envelope })
    expect(receive).not.toHaveBeenCalled()
    transport.deliver({ source: win, origin: win.location.origin, data: envelope })
    expect(receive).toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
  })
})

// ---- the desktop app's endpoint ----

describe('desktop transport', () => {
  const encode = (text: string) => new TextEncoder().encode(text)

  it("desktop transport reads the app's NDJSON mail and answers each session in lines", async () => {
    const lines: string[] = []
    const transport = createDesktopTransport(async (text) => void lines.push(text))
    const user = fakeUser()
    createPageBridge({
      transport,
      version: '1.2.3',
      controlVersion: 1,
      createControl: () => fakeControl() as unknown as WorkspaceControl,
      ask: user.ask,
      onClients: () => undefined,
    })
    const hello = JSON.stringify({
      v: 1,
      type: 'hello',
      id: 'h',
      session: 'd1',
      client: { name: 'Claude Code', version: '1' },
    })
    // a message split across two takes, then a malformed call and a call in one take
    transport.deliver(encode(hello.slice(0, 20)))
    transport.deliver(encode(`${hello.slice(20)}\n`))
    await vi.waitFor(() => expect(user.questions).toHaveLength(1))
    user.questions[0]!.answer(true)
    await vi.waitFor(() => expect(lines).toHaveLength(1))
    transport.deliver(
      encode(
        '{"v":1,"type":"call","id":"bad","session":"d1"}\n' +
          '{"v":1,"type":"call","id":"c","session":"d1","tool":"tabs_list","input":{}}\n',
      ),
    )
    await vi.waitFor(() => expect(lines).toHaveLength(3))
    expect(lines.every((line) => line.endsWith('\n'))).toBe(true)
    const [welcomed, invalid, result] = lines.map((line) => JSON.parse(line))
    expect(welcomed).toEqual({
      v: 1,
      type: 'welcome',
      id: 'h',
      session: 'd1',
      app: { kind: 'desktop', version: '1.2.3', controlVersion: 1 },
    })
    expect(invalid).toMatchObject({
      type: 'result',
      id: 'bad',
      session: 'd1',
      reply: { code: 'invalid' },
    })
    expect(result).toMatchObject({ type: 'result', id: 'c', session: 'd1', reply: { ok: true } })
  })

  it('desktop listener loads the bridge on the first mail and queues mail while it loads', async () => {
    let receive: ((bytes: Uint8Array) => void) | undefined
    const channel = {
      listen: vi.fn(async (receiver: (bytes: Uint8Array) => void) => void (receive = receiver)),
      send: vi.fn(async () => undefined),
    }
    const delivered: string[] = []
    let finish: (() => void) | undefined
    const load = vi.fn(
      () =>
        new Promise<(bytes: Uint8Array) => void>(
          (resolve) =>
            (finish = () =>
              resolve((bytes) => void delivered.push(new TextDecoder().decode(bytes)))),
        ),
    )
    await listenForDesktopBridge(channel, load)
    expect(channel.listen).toHaveBeenCalledOnce()
    expect(load).not.toHaveBeenCalled()
    receive!(encode('one\n'))
    receive!(encode('two\n'))
    expect(load).toHaveBeenCalledOnce()
    expect(load).toHaveBeenCalledWith(channel)
    finish!()
    await vi.waitFor(() => expect(delivered).toEqual(['one\n', 'two\n']))
    receive!(encode('three\n'))
    expect(delivered).toEqual(['one\n', 'two\n', 'three\n'])
    expect(load).toHaveBeenCalledOnce()
  })
})
