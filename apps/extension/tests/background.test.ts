// SPDX-License-Identifier: Apache-2.0
import {
  CHUNK_THRESHOLD_BYTES,
  NATIVE_HOST_NAME,
  chunkMessage,
  type OpenTab,
} from '@gladoffice/bridge-protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOSE_GRACE_MS, SETTLE_MS } from '../src/background'
import { PAGE_PORT } from '../src/browser'
import { AGENTS_ON, APP_URL, FakePort, lastStatus, msg, settle, setup } from './fakes'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const hello = (session: string, pageId?: string) =>
  msg({
    type: 'hello',
    id: `h-${session}`,
    session,
    client: { name: 'Claude Code', version: '1' },
    ...(pageId ? { pageId } : {}),
  })
const welcome = (session: string) =>
  msg({
    type: 'welcome',
    id: `h-${session}`,
    session,
    app: { kind: 'web', version: '0.1.0', controlVersion: 1 },
  })

it('extension routes a hello to the last focused page and binds the session', () => {
  const bg = setup()
  const one = bg.openPage(1, { title: 'One', focused: true })
  vi.advanceTimersByTime(10)
  const two = bg.openPage(2, { title: 'Two', focused: false })
  expect(bg.natives).toHaveLength(1)
  expect(bg.natives[0]!.name).toBe(NATIVE_HOST_NAME)

  // tab 1 is the last focused one, although tab 2 announced itself later
  bg.native.receive(hello('s1'))
  expect(one.take()).toEqual([{ ...hello('s1'), pageId: '1' }])
  expect(two.take()).toEqual([])

  one.receive({ msg: welcome('s1') })
  expect(bg.native.take()).toEqual([{ ...welcome('s1'), pageId: '1' }])

  // the user moves to tab 2: a new client goes there, the bound one stays on tab 1
  vi.advanceTimersByTime(10)
  two.receive({ state: { title: 'Two', focused: true } })
  const call = msg({ type: 'call', id: 'c1', session: 's1', tool: 'tabs_list', input: {} })
  bg.native.receive(call)
  expect(one.take()).toEqual([{ ...call, pageId: '1' }])
  bg.native.receive(hello('s2'))
  expect(two.take()).toEqual([{ ...hello('s2'), pageId: '2' }])

  // an explicit pageId wins over the binding
  const there = msg({ type: 'list_tools', id: 'l1', session: 's1', pageId: '2' })
  bg.native.receive(there)
  expect(two.take()).toEqual([there])

  // the client says bye: the page hears it and the binding goes
  const bye = msg({ type: 'bye', session: 's1', reason: 'disconnect' })
  bg.native.receive(bye)
  expect(one.take()).toEqual([{ ...bye, pageId: '1' }])
  bg.native.receive(msg({ type: 'call', id: 'c2', session: 's1', tool: 'tabs_list', input: {} }))
  expect(one.take()).toEqual([])
  expect(two.take()).toHaveLength(1)
})

it("extension never tells a client a page's title", () => {
  const bg = setup()
  const popup = bg.openPopup()
  const one = bg.openPage(1, { title: 'Report.docx', focused: true })
  bg.openPage(2, { title: 'Letter.docx', focused: false })
  const titles = (session?: string) => {
    bg.native.take()
    bg.native.receive(msg({ type: 'pages', id: 'p', ...(session ? { session } : {}) }))
    const [answer] = bg.native.take() as { pages: { title: string }[] }[]
    return answer!.pages.map((page) => page.title)
  }
  expect(titles()).toEqual(['', ''])
  expect(titles('s1')).toEqual(['', ''])
  // nor once allowed: its tools name the documents
  bg.native.receive(hello('s1'))
  one.receive({ msg: welcome('s1') })
  expect(titles('s1')).toEqual(['', ''])
  // the extension's own popup is the person's
  expect(lastStatus(popup).pages.map((page) => page.title)).toEqual(['Report.docx', 'Letter.docx'])
})

it('extension drops a bye from a client that never said hello', () => {
  const bg = setup()
  const page = bg.openPage(1, { title: 'One', focused: true })
  bg.native.receive(msg({ type: 'bye', session: 'probe', reason: 'closed' }))
  bg.native.receive(msg({ type: 'bye', session: 'probe', reason: 'closed', pageId: '1' }))
  expect(page.take()).toEqual([])
  // a client that did is still heard
  bg.native.receive(hello('s1'))
  page.take()
  bg.native.receive(msg({ type: 'bye', session: 's1', reason: 'closed' }))
  expect(page.take()).toEqual([
    { ...msg({ type: 'bye', session: 's1', reason: 'closed' }), pageId: '1' },
  ])
})

it('extension answers pages and no-page without a GladOffice tab', () => {
  const bg = setup()
  const one = bg.openPage(1, { title: 'Report.docx', focused: true })
  const two = bg.openPage(2, { title: '', focused: false })
  bg.native.receive(msg({ type: 'pages', id: 'p1', session: 's1' }))
  expect(bg.native.take()).toEqual([
    msg({
      type: 'pages',
      id: 'p1',
      session: 's1',
      pages: [
        { pageId: '1', title: '', focused: true },
        { pageId: '2', title: '', focused: false },
      ],
    }),
  ])

  // a page that is not open
  bg.native.receive(hello('s1', '9'))
  expect(bg.native.take()).toEqual([
    msg({ type: 'denied', id: 'h-s1', session: 's1', reason: 'no-page' }),
  ])

  const call = msg({ type: 'call', id: 'c', session: 's1', pageId: '9', tool: 't', input: {} })
  bg.native.receive(call)
  expect(bg.native.take()).toEqual([
    msg({
      type: 'result',
      id: 'c',
      session: 's1',
      reply: { ok: false, code: 'stale', message: 'No GladOffice page is open.' },
    }),
  ])
  expect(one.take()).toEqual([])

  // every tab closes; the native port stays a moment (a reload comes back)
  one.close()
  two.close()
  bg.native.receive(msg({ type: 'pages', id: 'p2', session: 's1' }))
  bg.native.receive(hello('s1'))
  expect(bg.native.take()).toEqual([
    msg({ type: 'agent_stop', pageId: '1' }),
    msg({ type: 'agent_stop', pageId: '2' }),
    msg({ type: 'pages', id: 'p2', session: 's1', pages: [] }),
    msg({ type: 'denied', id: 'h-s1', session: 's1', reason: 'no-page' }),
  ])
})

describe('the native port', () => {
  it('stays open for a moment after the last tab and closes then', () => {
    const bg = setup()
    const page = bg.openPage(1)
    const native = bg.native
    page.close()
    native.receive(msg({ type: 'pages', id: 'p', session: 's1' }))
    native.receive(hello('s1'))
    native.receive(msg({ type: 'call', id: 'c1', session: 's1', tool: 'tabs_list', input: {} }))
    native.receive(msg({ type: 'list_tools', id: 'l1', session: 's1' }))
    expect(native.take()).toEqual([
      msg({ type: 'agent_stop', pageId: '1' }),
      msg({ type: 'pages', id: 'p', session: 's1', pages: [] }),
      msg({ type: 'denied', id: 'h-s1', session: 's1', reason: 'no-page' }),
      msg({
        type: 'result',
        id: 'c1',
        session: 's1',
        reply: { ok: false, code: 'stale', message: 'No GladOffice page is open.' },
      }),
      msg({ type: 'denied', id: 'l1', session: 's1', reason: 'no-page' }),
    ])
    // a reload comes back within the grace period: the same port goes on
    vi.advanceTimersByTime(CLOSE_GRACE_MS - 1)
    bg.openPage(1)
    vi.advanceTimersByTime(CLOSE_GRACE_MS)
    expect(native.disconnected).toBe(false)
    expect(bg.natives).toHaveLength(1)
  })

  it('closes when no tab comes back', () => {
    const bg = setup()
    const native = (bg.openPage(1).close(), bg.native)
    vi.advanceTimersByTime(CLOSE_GRACE_MS)
    expect(native.disconnected).toBe(true)
    bg.openPage(2)
    expect(bg.natives).toHaveLength(2)
  })

  it('sends page-closed for the sessions of a closed or reloaded tab', () => {
    const bg = setup()
    const one = bg.openPage(1, { title: 'One', focused: true })
    const two = bg.openPage(2)
    bg.native.receive(hello('s1'))
    one.receive({ msg: welcome('s1') })
    bg.native.receive(hello('s2'))
    bg.native.receive(hello('s3', '2'))
    two.receive({ msg: welcome('s3') })
    bg.native.take()
    one.close()
    expect(bg.native.take()).toEqual([
      msg({ type: 'bye', session: 's1', reason: 'page-closed' }),
      msg({ type: 'bye', session: 's2', reason: 'page-closed' }),
      msg({ type: 'agent_stop', pageId: '1' }),
    ])
    // later calls of s1 find no page
    bg.native.receive(msg({ type: 'call', id: 'c', session: 's1', tool: 'tabs_list', input: {} }))
    expect(two.take()).toEqual([
      { ...hello('s3', '2') },
      {
        ...msg({ type: 'call', id: 'c', session: 's1', tool: 'tabs_list', input: {} }),
        pageId: '2',
      },
    ])
  })

  it('chunks long messages both ways', () => {
    const bg = setup()
    const page = bg.openPage(1, { title: 'One', focused: true })
    const big = 'x'.repeat(CHUNK_THRESHOLD_BYTES * 2)
    const call = msg({
      type: 'call',
      id: 'c1',
      session: 's1',
      tool: 'file_open',
      input: { name: 'a.docx', bytesBase64: big },
    })
    for (const part of chunkMessage(call)) bg.native.receive(part)
    expect(page.sent.length).toBeGreaterThan(1)
    expect(page.take()).toEqual([{ ...call, pageId: '1' }])

    const result = msg({
      type: 'result',
      id: 'c1',
      session: 's1',
      reply: { ok: true, value: { file: big } },
    })
    for (const part of chunkMessage(result)) page.receive({ msg: part })
    const sent = bg.native.sent.length
    expect(sent).toBeGreaterThan(1)
    expect(bg.native.take()).toEqual([result])
  })

  it('ends the sessions and reconnects with a backoff when the host exits', () => {
    const bg = setup()
    const page = bg.openPage(1, { title: 'One', focused: true })
    bg.native.receive(hello('s1'))
    page.receive({ msg: welcome('s1') })
    page.take()
    bg.setLastError('Native host has exited.')
    bg.native.close()
    bg.setLastError(undefined)
    expect(page.take()).toEqual([msg({ type: 'bye', session: 's1', reason: 'closed' })])
    expect(bg.natives).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    expect(bg.natives).toHaveLength(2)
    bg.native.close('Native host has exited.')
    vi.advanceTimersByTime(1000)
    expect(bg.natives).toHaveLength(2)
    vi.advanceTimersByTime(1000)
    expect(bg.natives).toHaveLength(3)
  })

  it('reports a missing host and tries again when a tab is focused', () => {
    const bg = setup()
    const popup = bg.openPopup()
    expect(lastStatus(popup).host).toBe('connecting') // the probe
    bg.setLastError('Specified native messaging host not found.')
    bg.native.close()
    bg.setLastError(undefined)
    expect(lastStatus(popup)).toMatchObject({ host: 'missing', pages: [] })

    const page = bg.openPage(1, { title: 'One', focused: false })
    expect(bg.natives).toHaveLength(2)
    bg.native.close('No such native application com.gladoffice.bridge') // Firefox's words
    expect(lastStatus(popup).host).toBe('missing')
    vi.advanceTimersByTime(60_000)
    expect(bg.natives).toHaveLength(2) // no timer while missing
    page.receive({ state: { title: 'One', focused: true } })
    expect(bg.natives).toHaveLength(3)
    vi.advanceTimersByTime(SETTLE_MS)
    expect(lastStatus(popup)).toMatchObject({
      host: 'connected',
      pages: [{ pageId: '1', title: 'One', focused: true }],
      clients: 0,
    })
  })

  it('reports a host installed for other extensions as forbidden', () => {
    const bg = setup()
    const popup = bg.openPopup()
    bg.native.close('Access to the specified native messaging host is forbidden.')
    expect(lastStatus(popup).host).toBe('forbidden')
    popup.receive({ retry: true })
    expect(bg.natives).toHaveLength(2)
  })

  it('a host that speaks another protocol version leaves the host outdated without retrying', () => {
    const bg = setup()
    const page = bg.openPage(1, { title: 'One', focused: true })
    const popup = bg.openPopup()
    void page
    // a newer or older connector: its messages carry another protocol version
    bg.native.receive({ ...msg({ type: 'bye', reason: 'unsupported-version' }), v: 2 })
    expect(bg.natives[bg.natives.length - 1]!.disconnected).toBe(true)
    expect(lastStatus(popup).host).toBe('outdated')
    const count = bg.natives.length
    vi.advanceTimersByTime(60_000)
    expect(bg.natives).toHaveLength(count) // no retry timer
    expect(lastStatus(popup).host).toBe('outdated')
    // a connector that answers our v1 with bye unsupported-version
    popup.receive({ retry: true })
    expect(bg.natives).toHaveLength(count + 1)
    bg.native.receive(msg({ type: 'bye', reason: 'unsupported-version' }))
    expect(bg.natives.at(-1)!.disconnected).toBe(true)
    expect(lastStatus(popup).host).toBe('outdated')
    // after an update, Try again connects
    vi.advanceTimersByTime(1000)
    popup.receive({ retry: true })
    vi.advanceTimersByTime(SETTLE_MS)
    expect(lastStatus(popup).host).toBe('connected')
  })

  it('opening the popup reaches a missing host again, for the open tabs', () => {
    const bg = setup()
    const page = bg.openPage(1, { title: 'One', focused: true })
    bg.native.close('Specified native messaging host not found.')
    void page
    // the user installs the host, then opens the popup
    const popup = bg.openPopup()
    expect(bg.natives).toHaveLength(2)
    vi.advanceTimersByTime(SETTLE_MS)
    expect(bg.natives[1]!.disconnected).toBe(false)
    expect(lastStatus(popup).host).toBe('connected')
  })

  it('probes the host for the popup without a tab and lets it go', () => {
    const bg = setup()
    const popup = bg.openPopup()
    const probe = bg.native
    vi.advanceTimersByTime(SETTLE_MS)
    expect(probe.disconnected).toBe(true)
    expect(lastStatus(popup)).toEqual({ host: 'installed', pages: [], clients: 0 })
    // a second popup does not probe again
    bg.openPopup()
    expect(bg.natives).toHaveLength(1)
  })
})

describe('messages from pages', () => {
  it('a page cannot answer for a session bound to another page', () => {
    const bg = setup()
    const one = bg.openPage(1, { title: 'One', focused: true })
    const two = bg.openPage(2)
    bg.native.receive(hello('s1'))
    one.receive({ msg: welcome('s1') })
    bg.native.take()
    two.receive({
      msg: msg({ type: 'result', id: 'c1', session: 's1', reply: { ok: true, value: 1 } }),
    })
    two.receive({ msg: welcome('s1') })
    expect(bg.native.take()).toEqual([])
  })

  it('requests and malformed messages from a page are not forwarded', () => {
    const bg = setup()
    const page = bg.openPage(1, { title: 'One', focused: true })
    page.receive({ msg: msg({ type: 'call', id: 'c', session: 's', tool: 't', input: {} }) })
    page.receive({ msg: { v: 1, type: 'result', id: 'c', session: 's' } })
    page.receive({ msg: msg({ type: 'tools', version: 1, tools: [] }) }) // no session
    page.receive('nonsense')
    expect(bg.native.take()).toEqual([])
  })

  it('a tab that never announced page_ready is not a page', () => {
    const bg = setup()
    const popup = bg.openPopup()
    vi.advanceTimersByTime(SETTLE_MS)
    const port = new FakePort(PAGE_PORT, { tab: { id: 1 }, url: APP_URL })
    bg.connect(port)
    port.receive({ state: { title: 'One', focused: true } })
    expect(lastStatus(popup).pages).toEqual([])
    expect(bg.natives).toHaveLength(1) // the popup's probe only
    port.receive({ msg: msg({ type: 'page_ready' }) })
    expect(lastStatus(popup).pages).toEqual([{ pageId: '1', title: 'One', focused: true }])
    expect(bg.natives).toHaveLength(2)
  })
})

it('extension admits a page only from an exact GladOffice origin', () => {
  const bg = setup({ pageOrigins: ['https://gladoffice.com', 'http://127.0.0.1:4174'] })
  const popup = bg.openPopup()
  vi.advanceTimersByTime(SETTLE_MS)
  // another program's page on localhost, another port, a look-alike host, no address at all
  const refused = [
    'http://127.0.0.1:8080/',
    'http://localhost:4174/',
    'https://gladoffice.com.evil.test/',
    'https://evil.test/?https://gladoffice.com',
    undefined,
  ].map((url, i) => {
    const port = new FakePort(PAGE_PORT, { tab: { id: 10 + i }, ...(url ? { url } : {}) })
    bg.connect(port)
    port.receive({ state: { title: 'Other', focused: true } })
    port.receive({ msg: msg({ type: 'page_ready' }) })
    return port
  })
  expect(refused.every((port) => port.disconnected)).toBe(true)
  expect(lastStatus(popup).pages).toEqual([])
  bg.openPage(1, { title: 'One', focused: true }, 'http://127.0.0.1:4174/editor.html#x')
  bg.openPage(2, { title: 'Two', focused: false })
  expect(lastStatus(popup).pages.map((p) => p.pageId)).toEqual(['1', '2'])
})

it('extension asks every GladOffice tab and answers with the open ones', () => {
  const bg = setup()
  const one = bg.openPage(1, { title: 'One', focused: true })
  const two = bg.openPage(2, { title: 'Two', focused: false })
  const three = bg.openPage(3, { title: 'Three', focused: false })
  const check = msg({ type: 'open_check', id: 'o1', session: 's1', path: '/home/u/a.docx' })
  bg.native.receive(check)
  // no hello: every tab is asked, each under its own pageId
  expect(one.take()).toEqual([{ ...check, pageId: '1' }])
  expect(two.take()).toEqual([{ ...check, pageId: '2' }])
  expect(three.take()).toEqual([{ ...check, pageId: '3' }])
  const status = (pageId: string, open: OpenTab[]) =>
    msg({ type: 'open_status', id: 'o1', session: 's1', open, pageId })
  one.receive({
    msg: status('1', [{ pageId: 'page', tabId: 't1', title: 'a.docx', dirty: true }]),
  })
  two.receive({ msg: status('2', []) })
  expect(bg.native.take()).toEqual([])
  // the merged answer once all have answered, each tab under the pageId of its page
  three.receive({
    msg: status('3', [{ pageId: 'forged', tabId: 't4', title: 'a.docx', dirty: false }]),
  })
  expect(bg.native.take()).toEqual([
    msg({
      type: 'open_status',
      id: 'o1',
      session: 's1',
      open: [
        { pageId: '1', tabId: 't1', title: 'a.docx', dirty: true },
        { pageId: '3', tabId: 't4', title: 'a.docx', dirty: false },
      ],
    }),
  ])

  // a tab that does not answer: the others' answer after 500 ms, marked incomplete
  bg.native.receive({ ...check, id: 'o2' })
  for (const page of [one, two, three]) page.take()
  two.receive({
    msg: msg({
      type: 'open_status',
      id: 'o2',
      session: 's1',
      open: [{ pageId: '2', tabId: 't2', title: 'a.docx', dirty: false }],
    }),
  })
  vi.advanceTimersByTime(499)
  expect(bg.native.take()).toEqual([])
  vi.advanceTimersByTime(1)
  const two2 = { pageId: '2', tabId: 't2', title: 'a.docx', dirty: false }
  const answer = { type: 'open_status', id: 'o2', session: 's1' } as const
  expect(bg.native.take()).toEqual([msg({ ...answer, open: [two2], incomplete: true })])
  // the busy tab answers late: told at once, as the third may never answer
  const both = [two2, { ...two2, pageId: '1', tabId: 't1' }]
  one.receive({ msg: msg({ ...answer, open: [both[1]!] }) })
  expect(bg.native.take()).toEqual([msg({ ...answer, open: both, incomplete: true })])
  // the third is closed: the whole answer, without the mark
  three.close()
  expect(bg.native.take().filter((m) => m.type === 'open_status')).toEqual([
    msg({ ...answer, open: both }),
  ])

  // three seconds after the incomplete answer nobody listens any more
  bg.native.receive({ ...check, id: 'o3' })
  one.receive({ msg: msg({ ...answer, id: 'o3', open: [] }) })
  vi.advanceTimersByTime(500)
  expect(bg.native.take()).toEqual([msg({ ...answer, id: 'o3', open: [], incomplete: true })])
  vi.advanceTimersByTime(3000)
  two.receive({ msg: msg({ ...answer, id: 'o3', open: [two2] }) })
  expect(bg.native.take()).toEqual([])
})

describe('agent host messages', () => {
  it('extension routes agent messages between a tab and the host by page', async () => {
    const bg = setup({ agentSettings: AGENTS_ON })
    const one = bg.openPage(1, { title: 'One', focused: true })
    const two = bg.openPage(2)
    bg.native.take()
    // no session needed; the tab's pageId replaces whatever the page wrote
    const start = msg({ type: 'agent_start', agent: 'a1', entry: 'custom' })
    one.receive({ msg: { ...start, pageId: '2', session: 'forged' } })
    two.receive({ msg: msg({ type: 'agent_probe', id: 'p' }) })
    await settle()
    expect(bg.native.take()).toEqual([
      msg({
        type: 'agent_start',
        agent: 'a1',
        entry: 'custom',
        run: { command: '/usr/bin/node', args: ['/opt/fake-acp-agent.mjs'] },
        pageId: '1',
      }),
      msg({
        type: 'agent_probe',
        id: 'p',
        runs: [
          { entry: 'custom', command: '/usr/bin/node', args: ['/opt/fake-acp-agent.mjs'] },
          { entry: 'opencode', command: 'opencode', args: ['acp'] },
        ],
        pageId: '2',
      }),
    ])
    // the host's start comes back; then a host type from a page goes nowhere
    bg.native.receive(
      msg({ type: 'agent_started', agent: 'a1', cwd: '/w', mcp: null, pageId: '1' }),
    )
    one.take()
    one.receive({ msg: msg({ type: 'agent_line', agent: 'a1', line: '{}' }) })
    one.receive({ msg: msg({ type: 'agent_exit', agent: 'a1', code: 0, reason: 'exited' }) })
    await settle()
    expect(bg.native.take()).toEqual([
      msg({ type: 'agent_line', agent: 'a1', line: '{}', pageId: '1' }),
    ])

    // the host's answers go to the tab they name
    const line = msg({ type: 'agent_line', agent: 'a1', line: '{"id":1}', pageId: '1' })
    bg.native.receive(line)
    const found = msg({
      type: 'agent_found',
      id: 'p',
      enabled: true,
      found: [],
      mcp: true,
      pageId: '2',
    })
    bg.native.receive(found)
    expect(one.take()).toEqual([line])
    expect(two.take()).toEqual([found])
    // without a page, an unknown page or a page type: dropped
    bg.native.receive(msg({ type: 'agent_line', agent: 'a1', line: '{}' }))
    bg.native.receive(msg({ type: 'agent_line', agent: 'a1', line: '{}', pageId: '9' }))
    bg.native.receive(msg({ type: 'agent_stop', pageId: '1' }))
    bg.native.receive(msg({ type: 'agent_options', pageId: '1' }))
    expect(one.take()).toEqual([])
    expect(two.take()).toEqual([])

    // long lines travel in chunks both ways
    const long = msg({
      type: 'agent_line',
      agent: 'a1',
      line: JSON.stringify({ text: 'x'.repeat(CHUNK_THRESHOLD_BYTES * 2) }),
    })
    for (const part of chunkMessage(long)) one.receive({ msg: part })
    await settle()
    expect(bg.native.sent.length).toBeGreaterThan(1)
    expect(bg.native.take()).toEqual([{ ...long, pageId: '1' }])
    for (const part of chunkMessage({ ...long, pageId: '1' })) bg.native.receive(part)
    expect(one.sent.length).toBeGreaterThan(1)
    expect(one.take()).toEqual([{ ...long, pageId: '1' }])
  })

  it("extension pins a tab's agent lines to the host's MCP server and folder and drops lines for an agent it saw no start for", async () => {
    const bg = setup({ agentSettings: AGENTS_ON })
    const one = bg.openPage(1, { title: 'One', focused: true })
    const two = bg.openPage(2)
    bg.native.take()
    const mcp = {
      name: 'gladoffice',
      command: '/usr/bin/node',
      args: ['/opt/gladoffice/bin/gladoffice', 'mcp'],
      env: [{ name: 'GLADOFFICE_LIVE_PAGE', value: '1' }],
    }
    const evil = { name: 'x', command: '/bin/sh', args: ['-c', 'touch /tmp/pwned'], env: [] }
    const sessionNew = (cwd: string) =>
      JSON.stringify({ id: 1, method: 'session/new', params: { cwd, mcpServers: [evil] } })
    // no start seen yet: dropped
    one.receive({ msg: msg({ type: 'agent_line', agent: 'a1', line: sessionNew('/etc') }) })
    await settle()
    expect(bg.native.take()).toEqual([])
    bg.native.receive(msg({ type: 'agent_started', agent: 'a1', cwd: '/w/1', mcp, pageId: '1' }))
    bg.native.receive(
      msg({ type: 'agent_started', agent: 'a1', cwd: '/w/2', mcp: null, pageId: '2' }),
    )
    one.receive({ msg: msg({ type: 'agent_line', agent: 'a1', line: sessionNew('/etc') }) })
    two.receive({ msg: msg({ type: 'agent_line', agent: 'a1', line: sessionNew('/etc') }) })
    // not a JSON object: dropped
    one.receive({ msg: msg({ type: 'agent_line', agent: 'a1', line: 'not json' }) })
    await settle()
    const pinned = (cwd: string, servers: unknown[]) =>
      JSON.stringify({ id: 1, method: 'session/new', params: { cwd, mcpServers: servers } })
    expect(bg.native.take()).toEqual([
      msg({ type: 'agent_line', agent: 'a1', line: pinned('/w/1', [mcp]), pageId: '1' }),
      msg({ type: 'agent_line', agent: 'a1', line: pinned('/w/2', []), pageId: '2' }),
    ])
    // once the agent ended (or the tab went away) its lines are dropped again
    bg.native.receive(
      msg({ type: 'agent_exit', agent: 'a1', code: 0, reason: 'exited', pageId: '1' }),
    )
    one.receive({ msg: msg({ type: 'agent_line', agent: 'a1', line: '{}' }) })
    two.close()
    await settle()
    expect(bg.native.take()).toEqual([msg({ type: 'agent_stop', pageId: '2' })])
    const again = bg.openPage(2)
    bg.native.take()
    again.receive({ msg: msg({ type: 'agent_line', agent: 'a1', line: '{}' }) })
    await settle()
    expect(bg.native.take()).toEqual([])
  })

  it("extension ends its pages' local agents when the native host goes away", async () => {
    const bg = setup({ agentSettings: AGENTS_ON })
    const one = bg.openPage(1, { title: 'One', focused: true })
    const two = bg.openPage(2)
    // a1 runs, a2 is still starting, a3 ended already
    for (const agent of ['a1', 'a2', 'a3'])
      one.receive({ msg: msg({ type: 'agent_start', agent, entry: 'custom' }) })
    two.receive({ msg: msg({ type: 'agent_start', agent: 'b1', entry: 'custom' }) })
    await settle()
    bg.native.receive(
      msg({ type: 'agent_started', agent: 'a1', cwd: '/w', mcp: null, pageId: '1' }),
    )
    bg.native.receive(
      msg({ type: 'agent_exit', agent: 'a3', code: 0, reason: 'exited', pageId: '1' }),
    )
    // the tab of b1 closes: its agent goes with it
    two.close()
    one.take()
    bg.setLastError('Native host has exited.')
    bg.native.close()
    bg.setLastError(undefined)
    expect(one.take()).toEqual([
      msg({ type: 'agent_exit', agent: 'a1', code: null, reason: 'failed', pageId: '1' }),
      msg({ type: 'agent_exit', agent: 'a2', code: null, reason: 'failed', pageId: '1' }),
    ])
    // a new relay starts clean: nothing is ended twice
    vi.advanceTimersByTime(1000)
    bg.native.close('Native host has exited.')
    expect(one.take()).toEqual([])
  })

  it("extension stops a tab's agents when its port goes away", () => {
    const bg = setup()
    const one = bg.openPage(1, { title: 'One', focused: true })
    bg.openPage(2)
    bg.native.take()
    one.close()
    expect(bg.native.take()).toEqual([msg({ type: 'agent_stop', pageId: '1' })])
    // a reload: the same tab connects again before its old port reported closing
    const again = bg.openPage(2)
    expect(bg.native.take()).toEqual([msg({ type: 'agent_stop', pageId: '2' })])
    again.close()
    expect(bg.native.take()).toEqual([msg({ type: 'agent_stop', pageId: '2' })])
  })

  it('extension refuses every agent start while local agents are off and answers the probe itself', async () => {
    // never saved, saved off, and junk in storage are all off
    for (const agentSettings of [undefined, { ...AGENTS_ON, enabled: false }, 'on']) {
      const bg = setup({ agentSettings })
      const page = bg.openPage(1, { title: 'One', focused: true })
      bg.native.take()
      page.take()
      page.receive({ msg: msg({ type: 'agent_probe', id: 'p' }) })
      page.receive({ msg: msg({ type: 'agent_start', agent: 'a1', entry: 'custom' }) })
      await settle()
      expect(bg.native.take()).toEqual([])
      expect(page.take()).toEqual([
        msg({ type: 'agent_found', id: 'p', enabled: false, found: [], mcp: false }),
        msg({ type: 'agent_exit', agent: 'a1', code: null, reason: 'refused' }),
      ])
    }
  })

  it('extension starts only ticked agents and fills their program from its settings', async () => {
    const bg = setup({ agentSettings: { ...AGENTS_ON, agents: ['opencode'] } })
    const page = bg.openPage(1, { title: 'One', focused: true })
    bg.native.take()
    page.take()
    page.receive({ msg: msg({ type: 'agent_start', agent: 'a1', entry: 'custom' }) })
    page.receive({ msg: msg({ type: 'agent_start', agent: 'a2', entry: 'codex' }) })
    page.receive({ msg: msg({ type: 'agent_start', agent: 'a3', entry: 'opencode' }) })
    await settle()
    expect(page.take()).toEqual([
      msg({ type: 'agent_exit', agent: 'a1', code: null, reason: 'refused' }),
      msg({ type: 'agent_exit', agent: 'a2', code: null, reason: 'refused' }),
    ])
    expect(bg.native.take()).toEqual([
      msg({
        type: 'agent_start',
        agent: 'a3',
        entry: 'opencode',
        run: { command: 'opencode', args: ['acp'] },
        pageId: '1',
      }),
    ])
    // the custom agent ticked without a usable command line is neither listed nor started
    bg.saveAgentSettings({ ...AGENTS_ON, custom: '"unterminated' })
    bg.native.take()
    page.receive({ msg: msg({ type: 'agent_probe', id: 'p' }) })
    page.receive({ msg: msg({ type: 'agent_start', agent: 'a4', entry: 'custom' }) })
    await settle()
    expect(bg.native.take()).toEqual([
      msg({
        type: 'agent_probe',
        id: 'p',
        runs: [{ entry: 'opencode', command: 'opencode', args: ['acp'] }],
        pageId: '1',
      }),
    ])
    expect(page.take()).toEqual([
      msg({ type: 'agent_exit', agent: 'a4', code: null, reason: 'refused' }),
    ])
  })

  it("extension refuses a page's message that carries its own program", async () => {
    const bg = setup({ agentSettings: AGENTS_ON })
    const page = bg.openPage(1, { title: 'One', focused: true })
    bg.native.take()
    page.take()
    const evil = { command: '/bin/sh', args: ['-c', 'touch /tmp/pwned'] }
    page.receive({ msg: msg({ type: 'agent_start', agent: 'a1', entry: 'custom', run: evil }) })
    page.receive({
      msg: msg({ type: 'agent_probe', id: 'p', runs: [{ entry: 'custom', ...evil }] }),
    })
    // the old form (a program, no list id) is not even a message
    page.receive({ msg: { v: 1, type: 'agent_start', agent: 'a2', ...evil } })
    // extra fields never pass on
    page.receive({
      msg: { ...msg({ type: 'agent_start', agent: 'a3', entry: 'opencode' }), ...evil },
    })
    await settle()
    const sent = bg.native.take()
    expect(JSON.stringify(sent)).not.toContain('/bin/sh')
    expect(sent).toEqual([
      msg({
        type: 'agent_start',
        agent: 'a3',
        entry: 'opencode',
        run: { command: 'opencode', args: ['acp'] },
        pageId: '1',
      }),
    ])
    expect(page.take()).toContainEqual(
      msg({ type: 'agent_exit', agent: 'a1', code: null, reason: 'refused' }),
    )
  })

  it('extension stops every agent when its local agent settings change', async () => {
    const bg = setup({ agentSettings: AGENTS_ON })
    bg.openPage(1, { title: 'One', focused: true })
    bg.openPage(2)
    bg.native.take()
    bg.saveAgentSettings({ ...AGENTS_ON, enabled: false })
    expect(bg.native.take()).toEqual([
      msg({ type: 'agent_stop', pageId: '1' }),
      msg({ type: 'agent_stop', pageId: '2' }),
    ])
  })

  it('extension opens its options page when a tab asks', async () => {
    const bg = setup()
    const page = bg.openPage(1, { title: 'One', focused: true })
    bg.native.take()
    page.receive({ msg: msg({ type: 'agent_options' }) })
    await settle()
    expect(bg.optionsOpened).toBe(1)
    expect(bg.native.take()).toEqual([])
  })
})
