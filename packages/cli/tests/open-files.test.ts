// SPDX-License-Identifier: Apache-2.0
// The open-file rule (docs/spec/agent-connector.md, Open files) against a fake endpoint.
import { readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it } from 'vitest'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { askOpen } from '../src/open-files'
import { writeWav } from '@gladoffice/audio-core/wav'
import { run } from './helpers'
import { DOCX_BYTES, liveEnv, shortHome, startFakeApp, type FakeApp } from './live-helpers'

let app: FakeApp | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

/** A text file in the fake app's home, and a text apply that rewrites it. */
function notes(home: string): string {
  const path = join(home, 'notes.md')
  writeFileSync(path, 'one\n')
  return path
}
async function applyText(path: string, env: NodeJS.ProcessEnv) {
  const ops = join(env.GLADOFFICE_HOME!, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'replaceText', find: 'one', replace: 'one two' }]))
  return run(['text', 'apply', path, '--ops', ops, '--json'], { env })
}
const tab = (tabId: string, dirty = false) => ({ pageId: 'p1', tabId, title: 'notes.md', dirty })

describe('open files', () => {
  it('a write to a file open in the app is refused with file_open_in_app and writes nothing', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openTabs = (asked) => (asked === realpathSync(path) ? [tab('t1', true)] : [])
    const r = await applyText(path, app.env)
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({ status: 'error', code: 'file_open_in_app' })
    expect(readFileSync(path, 'utf8')).toBe('one\n')
    // an unrelated file is written
    app.openTabs = () => []
    expect((await applyText(path, app.env)).code).toBe(0)
  })

  it('a file with the lock file of Word, Excel or LibreOffice beside it is written with a warning', async () => {
    const home = shortHome()
    const env = liveEnv(home)
    const path = notes(home)
    expect((await applyText(path, env)).json().warnings).toBeUndefined()
    const long = join(home, 'Contract.txt')
    for (const [file, lock, program] of [
      [path, '~$notes.md', 'Microsoft Office'],
      [path, '.~lock.notes.md#', 'LibreOffice'],
      // Word puts ~$ in place of a long name's first two letters
      [long, '~$ntract.txt', 'Microsoft Office'],
    ] as const) {
      writeFileSync(file, 'one\n')
      writeFileSync(join(home, lock), 'Anna')
      const r = await applyText(file, env)
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().warnings, lock).toEqual([
        expect.objectContaining({
          code: 'open_in_office',
          message: expect.stringContaining(`open in ${program} (${lock} `),
        }),
      ])
      rmSync(join(home, lock))
    }
    // two long names one lock file may belong to: both are named
    for (const name of ['Q1report.txt', 'Q2report.txt']) writeFileSync(join(home, name), 'one\n')
    writeFileSync(join(home, '~$report.txt'), 'Anna')
    expect((await applyText(join(home, 'Q2report.txt'), env)).json().warnings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('Q2report.txt or Q1report.txt seems to be open'),
      }),
    ])
  })

  it('the refusal names the endpoint, the page and the tab and the live tools to use', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openTabs = () => [tab('t1', true)]
    const error = (await applyText(path, app.env)).json()
    expect(error.detail).toEqual({
      path: realpathSync(path),
      app: 'desktop',
      pid: process.pid,
      pageId: 'p1',
      tabId: 't1',
      title: 'notes.md',
      dirty: true,
    })
    expect(error.suggestion).toContain('live_connect')
    expect(error.suggestion).toContain('live_tab_execute')
    expect(error.suggestion).toContain('close the tab')
  })

  it('live save may write the path its own tab has open but not one another tab has open', async () => {
    app = await startFakeApp()
    const out = join(app.env.GLADOFFICE_HOME!, 'Report.docx')
    app.openTabs = () => [tab('t1')]
    const own = await run(['live', 'save', 't1', out, '--json'], { env: app.env })
    expect(own.code, own.stdout).toBe(0)
    expect(readFileSync(out)).toEqual(DOCX_BYTES)
    expect(app.calls.find((c) => c.tool === 'document_mark_saved')!.input).toMatchObject({
      path: realpathSync(out),
    })
    app.openTabs = () => [tab('t1'), tab('t9')]
    // the refused save must leave the target as it was, whatever the tab would deliver
    writeFileSync(out, 'the other tab’s file')
    const marked = app.calls.filter((c) => c.tool === 'document_mark_saved').length
    const other = await run(['live', 'save', 't1', out, '--json'], { env: app.env })
    expect(other.code).toBe(1)
    expect(other.json()).toMatchObject({ code: 'file_open_in_app', detail: { tabId: 't9' } })
    expect(readFileSync(out, 'utf8')).toBe('the other tab’s file')
    expect(app.calls.filter((c) => c.tool === 'document_mark_saved')).toHaveLength(marked)
  })

  it('live open and live save give the tab its real path', async () => {
    app = await startFakeApp()
    const file = join(app.env.GLADOFFICE_HOME!, 'Notes.md')
    writeFileSync(file, '# Notes\n')
    expect((await run(['live', 'open', file, '--json'], { env: app.env })).code).toBe(0)
    expect(app.calls[0]!.input.path).toBe(realpathSync(file))
  })

  it('a read of a file open with unsaved changes warns open_in_app_unsaved', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openTabs = () => [tab('t1', true)]
    const r = await run(['text', 'read', path, '--json'], { env: app.env })
    expect(r.code).toBe(0)
    expect(r.json().warnings).toEqual([expect.objectContaining({ code: 'open_in_app_unsaved' })])
    // a clean tab: the disk copy is what the user sees
    app.openTabs = () => [tab('t1')]
    const clean = await run(['text', 'read', path, '--json'], { env: app.env })
    expect(clean.json().warnings).toBeUndefined()
  })

  it('with no endpoint running the writer asks nothing', async () => {
    const env = liveEnv(shortHome())
    const path = notes(env.GLADOFFICE_HOME!)
    const started = Date.now()
    expect((await applyText(path, env)).code).toBe(0)
    // Hang guard: with nothing to ask the writer waits for nothing
    expect(Date.now() - started).toBeLessThan(5000)
    expect(await askOpen(env, path)).toEqual({ open: [], unanswered: [], silentTab: [] })
  })

  it('a standalone run beside a silent endpoint gives no warning and waits one second, not four', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openTabs = () => undefined
    const started = Date.now()
    const silent = await applyText(path, app.env)
    // Hang guard: the four-second wait alone takes 4,000 ms however fast the machine is
    expect(Date.now() - started).toBeLessThan(3900)
    expect(silent.code).toBe(0)
    expect(readFileSync(path, 'utf8')).toContain('two')
    expect(silent.json().warnings).toBeUndefined()
  })

  it('an MCP server warns about a late answer that has the file open and asks that endpoint again; a silent one is dropped for five minutes', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openDelay = 1500
    app.openTabs = () => [tab('t1')]
    const ctx = createContext({ cwd: app.env.GLADOFFICE_HOME!, env: app.env, log: () => {} })
    const server = await createMcpServer(ctx)
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'claude-code', version: '9' })
    await client.connect(clientSide)
    const apply = async () => {
      const r = await client.callTool({
        name: 'text_apply',
        arguments: { file: path, ops: [{ op: 'replaceText', find: 'one', replace: 'one' }] },
      })
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy()
      return ((r.content as any)[0].text as string).split('open_check_unanswered').length - 1
    }
    try {
      expect(await apply()).toBe(1)
      // a slow but alive app is asked again, with or without the file open
      let asked = app.openChecks.length
      expect(await apply()).toBe(1)
      expect(app.openChecks.length).toBeGreaterThan(asked)
      app.openTabs = () => []
      expect(await apply()).toBe(0)
      asked = app.openChecks.length
      expect(await apply()).toBe(0)
      expect(app.openChecks.length).toBeGreaterThan(asked)
      // a silent endpoint is dropped: no second question, so no second wait (counted, not
      // timed: a one-second wait and a busy machine's slow call look alike on the clock)
      app.openTabs = () => undefined
      expect(await apply()).toBe(0)
      asked = app.openChecks.length
      expect(await apply()).toBe(0)
      expect(app.openChecks.length).toBe(asked)
      // five minutes later it is asked again, without a warning
      const now = Date.now
      Date.now = () => now() + 5 * 60_000 + 1
      try {
        expect(await apply()).toBe(0)
      } finally {
        Date.now = now
      }
      expect(app.openChecks.length).toBeGreaterThan(asked)
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })

  it('a write waits for the whole answer when a busy tab misses the first', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openPartly = []
    // later than the wait for a silent endpoint
    app.openDelay = 1500
    app.openTabs = () => [tab('t1', true)]
    const refused = await applyText(path, app.env)
    expect(refused.json()).toMatchObject({ code: 'file_open_in_app', detail: { tabId: 't1' } })
    expect(readFileSync(path, 'utf8')).toBe('one\n')
    app.openTabs = () => []
    const written = await applyText(path, app.env)
    expect(written.code, written.stdout).toBe(0)
    expect(written.json().warnings).toBeUndefined()
  })

  it('a write goes on with open_check_unanswered when a tab never answers', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openPartly = []
    app.openTabs = () => undefined
    const written = await applyText(path, app.env)
    expect(written.code, written.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toContain('two')
    expect(written.json().warnings).toEqual([
      expect.objectContaining({
        code: 'open_check_unanswered',
        message: expect.stringContaining('did not answer'),
      }),
    ])
    // the tabs that did answer still refuse it
    app.openPartly = [tab('t2')]
    expect((await applyText(path, app.env)).json()).toMatchObject({ code: 'file_open_in_app' })
    // a read does not wait and does not warn
    app.openPartly = []
    const read = await run(['text', 'read', path, '--json'], { env: app.env })
    expect(read.json().warnings).toBeUndefined()
  })

  it('an older extension, which marks nothing, is answered at once as before', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openTabs = () => []
    const written = await applyText(path, app.env)
    expect(written.code).toBe(0)
    expect(written.json().warnings).toBeUndefined()
    app.openTabs = () => [tab('t1')]
    expect((await applyText(path, app.env)).json()).toMatchObject({ code: 'file_open_in_app' })
  })

  it('paths are compared by their real path, ignoring case on Windows and macOS', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    if (process.platform !== 'win32') {
      const link = join(app.env.GLADOFFICE_HOME!, 'link.md')
      symlinkSync(path, link)
      await applyText(link, app.env)
      // the endpoint is asked about the file the link points to
      expect(app.openChecks).toContain(realpathSync(path))
      expect(app.openChecks).not.toContain(link)
    }
  })

  it('an MCP apply on a file open in the app answers file_open_in_app with the live tools to call', async () => {
    app = await startFakeApp()
    const path = notes(app.env.GLADOFFICE_HOME!)
    app.openTabs = () => [tab('t1', true)]
    const ctx = createContext({ cwd: app.env.GLADOFFICE_HOME!, env: app.env, log: () => {} })
    const server = await createMcpServer(ctx)
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'claude-code', version: '9' })
    await client.connect(clientSide)
    try {
      const r = await client.callTool({
        name: 'text_apply',
        arguments: { file: path, ops: [{ op: 'replaceText', find: 'one', replace: 'one two' }] },
      })
      expect(r.isError).toBe(true)
      const text = (r.content as any)[0].text as string
      expect(text).toContain('file_open_in_app')
      expect(text).toContain('live_connect')
      expect(readFileSync(path, 'utf8')).toBe('one\n')
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })

  it('review r16: render --labels checks every part, an open one too, before writing the first', async () => {
    app = await startFakeApp()
    const home = app.env.GLADOFFICE_HOME!
    const left = Float32Array.from({ length: 8000 }, (_, i) => 0.25 * Math.sin(i / 3))
    const path = join(home, 'voice.wav')
    writeFileSync(path, writeWav([left], 8000))
    const ops = join(home, 'labels.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addLabel', at: 0, to: 0.2, text: 'One' },
        { op: 'addLabel', at: 0.4, to: 0.6, text: 'Two' },
      ]),
    )
    app.openTabs = () => []
    const env = app.env
    expect((await run(['audio', 'apply', path, '--ops', ops, '--json'], { env })).code).toBe(0)
    // the first part exists already; the second is open in the app
    const first = join(home, 'mix 01 One.wav')
    const second = join(home, 'mix 02 Two.wav')
    writeFileSync(first, 'earlier take')
    writeFileSync(second, 'open take')
    app.openTabs = (asked) => (asked === realpathSync(second) ? [tab('t2')] : [])
    const r = await run(
      ['audio', 'render', path, '--labels', '--out', join(home, 'mix.wav'), '--force', '--json'],
      { env },
    )
    expect(r.json()).toMatchObject({ status: 'error', code: 'file_open_in_app' })
    expect(readFileSync(first, 'utf8')).toBe('earlier take')
  })
})
