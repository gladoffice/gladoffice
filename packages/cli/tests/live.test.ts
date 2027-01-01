// SPDX-License-Identifier: Apache-2.0
// `gladoffice live …` and the MCP live_* tools against a fake app that answers like the
// workspace control (docs/spec/browser-bridge.md, CLI).
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeEndpointManifest } from '@gladoffice/bridge-protocol/node'
import { packPackage } from '@gladoffice/platform/package-folder'
import { createContext, disposeContext } from '../src/mcp/run'
import { liveTiming } from '../src/mcp/live'
import { createMcpServer } from '../src/mcp/server'
import { run } from './helpers'
import type { Reply } from '@gladoffice/bridge-protocol'
import { DOCX_BYTES, FAKE_TOOLS, startFakeApp, type FakeApp } from './live-helpers'

let app: FakeApp | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

describe('gladoffice live', () => {
  it('live save writes the bytes and marks the tab saved', async () => {
    app = await startFakeApp()
    const out = join(app.env.GLADOFFICE_HOME!, 'out', 'Final.docx')
    const r = await run(['live', 'save', 't1', out, '--json'], { env: app.env })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(readFileSync(out)).toEqual(DOCX_BYTES)
    expect(app.hellos).toEqual(['gladoffice CLI'])
    expect(app.calls).toEqual([
      { tool: 'document_save', input: { tabId: 't1', deliver: 'bytes' } },
      {
        tool: 'document_mark_saved',
        input: { tabId: 't1', name: 'Final.docx', revision: 'rev-1', path: realpathSync(out) },
      },
    ])
    const json = r.json()
    expect(json.detail).toMatchObject({ path: out, marked: true, saved: true, dirty: false })
    expect(json.warnings).toEqual([{ code: 'save_notice', message: 'Comments were kept.' }])

    // without --json stdout is the answer alone, notices included
    const plain = await run(['live', 'save', 't1', out], { env: app.env })
    expect(JSON.parse(plain.stdout)).toMatchObject({
      notices: ['Comments were kept.'],
      marked: true,
    })

    // another format is a copy: written, and the tab is not marked saved
    const odt = join(app.env.GLADOFFICE_HOME!, 'Final.odt')
    const copy = await run(['live', 'save', 't1', odt, '--format', 'odt', '--json'], {
      env: app.env,
    })
    expect(copy.code, copy.stdout).toBe(0)
    expect(copy.json().detail).toMatchObject({ path: odt, marked: false })
    expect(app.calls.at(-1)).toEqual({
      tool: 'document_save_as',
      input: { tabId: 't1', format: 'odt', deliver: 'bytes' },
    })
  })

  it('live save never writes over a file holding an audio project of a newer version', async () => {
    app = await startFakeApp()
    const out = join(app.env.GLADOFFICE_HOME!, 'Final.docx')
    const newer = packPackage(
      new Map([
        ['mimetype', new TextEncoder().encode('application/vnd.gladoffice.audio+zip')],
        ['project.json', new TextEncoder().encode('{"format":"gladaudio","schema":1,"minor":5}')],
      ]),
    )
    writeFileSync(out, newer)
    const r = await run(['live', 'save', 't1', out, '--json'], { env: app.env })
    expect(r.code, r.stdout).not.toBe(0)
    expect(r.json().message).toContain('was made by a newer GladOffice')
    expect(new Uint8Array(readFileSync(out))).toEqual(newer)
    expect(app.calls.map((c) => c.tool)).toEqual(['document_save'])
  })

  it("live save refuses a path whose extension is not the delivered file's", async () => {
    app = await startFakeApp()
    const out = join(app.env.GLADOFFICE_HOME!, 'Final.odt')
    const r = await run(['live', 'save', 't1', out, '--json'], { env: app.env })
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({
      code: 'invalid_argument',
      detail: { delivered: 'Report.docx' },
    })
    expect(existsSync(out)).toBe(false)
    expect(app.calls.map((c) => c.tool)).toEqual(['document_save'])
  })

  it("live open sends the file's bytes and live export writes the export", async () => {
    app = await startFakeApp()
    const file = join(app.env.GLADOFFICE_HOME!, 'Notes.md')
    writeFileSync(file, '# Notes\n')
    const opened = await run(['live', 'open', file, '--json'], { env: app.env })
    expect(opened.code, opened.stdout).toBe(0)
    expect(app.calls[0]).toEqual({
      tool: 'file_open',
      input: {
        name: 'Notes.md',
        bytesBase64: Buffer.from('# Notes\n').toString('base64'),
        path: realpathSync(file),
      },
    })
    expect(opened.json().detail).toEqual({ tabId: 't2', kind: 'docs', title: 'Notes.md' })

    const pdf = join(app.env.GLADOFFICE_HOME!, 'Report.pdf')
    const exported = await run(['live', 'export', 't1', 'pdf', pdf], { env: app.env })
    expect(exported.code, exported.stderr).toBe(0)
    expect(readFileSync(pdf, 'utf8')).toBe('%PDF')
    // without --json the answer is printed as JSON
    expect(JSON.parse(exported.stdout)).toMatchObject({ path: pdf, name: 'Report.pdf', size: 4 })
    expect(app.calls[1]).toEqual({
      tool: 'document_export',
      input: { tabId: 't1', format: 'pdf', deliver: 'bytes' },
    })
    // review r9: a sound export names the Info its format could not hold
    const fallback = app.answer
    app.answer = (call) =>
      call.tool === 'document_export'
        ? {
            ok: true,
            value: {
              file: {
                name: 'Take.flac',
                mimeType: 'audio/flac',
                size: 4,
                base64: Buffer.from('fLaC').toString('base64'),
              },
              infoDropped: ['keywords'],
              notices: ['Kept as font names: Nope'],
            },
          }
        : fallback(call)
    const flac = join(app.env.GLADOFFICE_HOME!, 'Take.flac')
    const sound = await run(['live', 'export', 't1', 'flac', flac, '--json'], { env: app.env })
    expect(sound.code, sound.stdout).toBe(0)
    expect(JSON.stringify(sound.json())).toContain('"infoDropped":["keywords"]')
    // and what the export left out (the dialog's notice)
    expect(JSON.stringify(sound.json())).toContain('"notices":["Kept as font names: Nope"]')
    // the export dialog's options, and File › Open with
    const again = join(app.env.GLADOFFICE_HOME!, 'Take 2.flac')
    const options = ['--options', '{"bitrate":128}']
    expect(
      (await run(['live', 'export', 't1', 'flac', again, ...options], { env: app.env })).code,
    ).toBe(0)
    expect(app.calls.at(-1)!.input).toEqual({
      tabId: 't1',
      format: 'flac',
      options: { bitrate: 128 },
      deliver: 'bytes',
    })
    expect((await run(['live', 'open', file, '--editor', 'code'], { env: app.env })).code).toBe(0)
    expect(app.calls.at(-1)).toMatchObject({ tool: 'file_open', input: { editor: 'code' } })
    const wrong = await run(['live', 'open', file, '--options', '{}', '--json'], { env: app.env })
    expect(wrong.json()).toMatchObject({ code: 'invalid_argument' })
  })

  it('live open and export refuse an empty editor or options', async () => {
    app = await startFakeApp()
    const file = join(app.env.GLADOFFICE_HOME!, 'Notes.md')
    writeFileSync(file, '# Notes\n')
    const out = join(app.env.GLADOFFICE_HOME!, 'Take.flac')
    const invalid = [
      ['live', 'open', file, '--editor=', '--json'],
      ['live', 'export', 't1', 'flac', out, '--options=', '--json'],
    ]
    for (const argv of invalid) {
      const refused = await run(argv, { env: app.env })
      expect(refused.code, argv.join(' ')).not.toBe(0)
      expect(refused.json(), argv.join(' ')).toMatchObject({ code: 'invalid_argument' })
    }
    // refused before connecting
    expect(app.hellos).toEqual([])
    expect(app.calls).toEqual([])
    expect(existsSync(out)).toBe(false)
    // and the same answer with no app running
    const env = app.env
    await app.close()
    app = undefined
    for (const argv of invalid)
      expect((await run(argv, { env })).json(), argv.join(' ')).toMatchObject({
        code: 'invalid_argument',
      })
  })

  it('live inspect gives a look, live run takes it and gives the next, and no two readers share one', async () => {
    app = await startFakeApp()
    const env = { env: app.env }
    const answer = async (...argv: string[]) => (await run(['live', ...argv, '--json'], env)).json()
    const { look } = (await answer('inspect', 't1')).detail
    expect(look).toMatch(/^[0-9a-f]{8}$/)
    const edit = ['run', 't1', 'apply_ops', '{"ops":[]}']
    // the chain: each answer carries the look of the next run
    for (let i = 0; i < 2; i++)
      expect((await answer(...edit, '--look', look)).detail.look).toBe(look)
    const other = (await answer('call', 'tab_inspect', '{"tabId":"t1"}')).detail.look
    await answer('call', 'tab_execute', '{"tabId":"t1"}', '--look', other)
    expect(app.helloTokens).toEqual([look, look, look, other, other])
    expect(other).not.toBe(look)
    expect(app.calls[1]!.input).toEqual({ tabId: 't1', tool: 'apply_ops', input: { ops: [] } })
    // nothing else is an AI that reads
    expect((await answer('tabs')).detail).not.toHaveProperty('look')
    expect(app.helloTokens.at(-1)).toBeUndefined()

    app.answer = () => ({ ok: false, code: 'stale', message: 'You have not looked yet.' })
    for (const blind of [edit, ['call', 'tab_execute', '{"tabId":"t1"}']])
      expect(await answer(...blind)).toMatchObject({
        code: 'live_refused',
        suggestion: 'run `gladoffice live inspect t1` and pass its look: --look <id>',
      })
    expect(app.helloTokens.at(-1)).toMatch(/^[0-9a-f]{8}$/)
    expect((await answer(...edit, '--look', look)).suggestion).toBeUndefined()
    expect(await answer('inspect', 't1', '--look', look)).toMatchObject({
      code: 'invalid_argument',
    })
    expect(await answer(...edit, '--look=')).toMatchObject({ code: 'invalid_argument' })
  })

  it('runs a tab tool, calls any control tool and reports refusals with the control code', async () => {
    app = await startFakeApp()
    const ran = await run(['live', 'run', 't1', 'apply_ops', '{"ops":[]}', '--json'], {
      env: app.env,
    })
    expect(ran.code, ran.stdout).toBe(0)
    expect(app.calls[0]).toEqual({
      tool: 'tab_execute',
      input: { tabId: 't1', tool: 'apply_ops', input: { ops: [] } },
    })
    const inputFile = join(app.env.GLADOFFICE_HOME!, 'input.json')
    writeFileSync(inputFile, '{"query":"x"}')
    expect(
      (await run(['live', 'call', 'recent_list', `@${inputFile}`], { env: app.env })).code,
    ).toBe(0)
    expect(app.calls[1]).toEqual({ tool: 'recent_list', input: { query: 'x' } })

    app.answer = () => ({ ok: false, code: 'busy', message: 'An AI conversation is running.' })
    const busy = await run(['live', 'call', 'undo', '--json'], { env: app.env })
    expect(busy.code).toBe(1)
    expect(busy.json()).toMatchObject({
      code: 'live_refused',
      message: 'An AI conversation is running.',
      detail: { app_code: 'busy' },
    })
    const bad = await run(['live', 'call', 'undo', '[1]', '--json'], { env: app.env })
    expect(bad.json().code).toBe('invalid_json')
  })

  it('live tools lists the control tools and live inspect asks the tab for its context', async () => {
    app = await startFakeApp()
    const tools = await run(['live', 'tools', '--json'], { env: app.env })
    expect(tools.code, tools.stdout).toBe(0)
    const listed = JSON.stringify(tools.json())
    for (const t of FAKE_TOOLS) expect(listed).toContain(`"${t.name}"`)
    const inspected = await run(['live', 'inspect', 't1', '--json'], { env: app.env })
    expect(inspected.code, inspected.stdout).toBe(0)
    expect(app.calls.at(-1)).toEqual({ tool: 'tab_inspect', input: { tabId: 't1' } })
    expect(JSON.stringify(inspected.json())).toContain('"tab_inspect"')
  })

  it('live status says that page names come after Allow', async () => {
    app = await startFakeApp()
    const status = async () => (await run(['live', 'status', '--json'], { env: app!.env })).json()
    expect((await status()).detail.hint).toBeUndefined()
    app.pageTitle = ''
    const { detail } = await status()
    expect(detail.endpoints[0].pages).toEqual([{ pageId: 'p1', title: '', focused: true }])
    expect(detail.hint).toContain('after the user allows')
  })

  it('lists apps and tabs without asking, and says when no app runs', async () => {
    app = await startFakeApp()
    const status = await run(['live', 'status', '--json'], { env: app.env })
    expect(status.json().detail.endpoints).toEqual([
      expect.objectContaining({
        kind: 'desktop',
        pid: process.pid,
        label: 'Fake app',
        pages: [{ pageId: 'p1', title: 'GladOffice', focused: true }],
      }),
    ])
    expect(app.hellos).toEqual([])
    const env = app.env
    await app.close()
    app = undefined
    const none = await run(['live', 'tabs', '--json'], { env })
    expect(none.code).toBe(4)
    expect(none.json()).toMatchObject({
      code: 'live_unavailable',
      detail: { needs: 'app' },
      message: 'no GladOffice app is running',
    })
  })

  it('endpoint choice skips a refused endpoint and removes its files', async () => {
    app = await startFakeApp()
    // a newer manifest of a live process (the test runner's parent) with no socket behind it
    const ghost = process.ppid
    await writeEndpointManifest(app.dir, {
      kind: 'web',
      pid: ghost,
      startedAt: Date.now() + 1000,
      label: 'Ghost',
    })
    const r = await run(['live', 'tabs', '--json'], { env: app.env })
    expect(r.code, r.stdout).toBe(0)
    expect(existsSync(join(app.dir, `web-${ghost}.json`))).toBe(false)
  })
})

describe('MCP live tools', () => {
  it('MCP live tools connect on request and mirror the live catalog', async () => {
    app = await startFakeApp()
    const ctx = createContext({ cwd: app.env.GLADOFFICE_HOME!, env: app.env, log: () => {} })
    const server = await createMcpServer(ctx)
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'claude-code', version: '9' })
    let changed = 0
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
      changed++
    })
    await client.connect(clientSide)
    try {
      const before = (await client.listTools()).tools.map((t) => t.name)
      expect(before).toContain('live_status')
      expect(before).toContain('live_connect')
      expect(before.filter((n) => n.startsWith('live_'))).toHaveLength(2)

      const pages = await client.callTool({ name: 'live_status', arguments: {} })
      expect(JSON.parse((pages.content as any)[0].text)).toMatchObject({
        endpoints: [{ kind: 'desktop', pages: [{ pageId: 'p1' }] }],
        connected: null,
      })
      expect(app.hellos).toEqual([])

      const connected = await client.callTool({ name: 'live_connect', arguments: {} })
      expect(JSON.parse((connected.content as any)[0].text)).toMatchObject({
        app: { kind: 'desktop', controlVersion: 1 },
        pageId: 'p1',
        tools: FAKE_TOOLS.map((t) => `live_${t.name}`),
      })
      expect(app.hellos).toEqual(['claude-code'])
      await vi.waitFor(() => expect(changed).toBeGreaterThan(0))

      const tools = new Map((await client.listTools()).tools.map((t) => [t.name, t]))
      const { $schema: _draft, ...tabs } = tools.get('live_tabs_list')!.inputSchema as any
      expect(tabs).toEqual(FAKE_TOOLS[0]!.inputSchema)
      expect(tools.get('live_tabs_list')!.annotations?.readOnlyHint).toBe(true)
      // a tool the control marks destructive is a destructive hint to the harness
      expect(tools.get('live_tabs_list')!.annotations?.destructiveHint).toBe(false)
      expect(tools.get('live_document_save')!.annotations?.destructiveHint).toBe(true)
      expect(tools.get('live_tab_execute')!.annotations?.destructiveHint).toBe(true)
      expect(tools.get('live_document_export')!.annotations?.destructiveHint).toBe(false)
      const save = tools.get('live_document_save')!.inputSchema as any
      expect(Object.keys(save.properties).sort()).toEqual(['path', 'tabId'])
      expect(save.required).toEqual(['path'])
      const open = tools.get('live_file_open')!.inputSchema as any
      expect(Object.keys(open.properties).sort()).toEqual([
        'activate',
        'editor',
        'path',
        'recentId',
      ])

      // save with the active tab pinned first
      const out = join(app.env.GLADOFFICE_HOME!, 'Saved.docx')
      const saved = await client.callTool({ name: 'live_document_save', arguments: { path: out } })
      expect(saved.isError).toBeFalsy()
      expect(readFileSync(out)).toEqual(DOCX_BYTES)
      expect(app.calls.map((c) => c.tool)).toEqual([
        'tabs_list',
        'document_save',
        'document_mark_saved',
      ])
      expect(app.calls[2]!.input).toEqual({
        tabId: 't1',
        name: 'Saved.docx',
        revision: 'rev-1',
        path: realpathSync(out),
      })
      // a browser tab that never answers: every save waits for it and says so
      const answers = app.openTabs
      app.openPartly = []
      app.openTabs = () => undefined
      for (let i = 0; i < 2; i++) {
        const warned = await client.callTool({
          name: 'live_document_save',
          arguments: { path: out },
        })
        expect(JSON.parse((warned.content as any)[0].text).warnings).toEqual([
          expect.objectContaining({ code: 'open_check_unanswered' }),
        ])
      }
      app.openPartly = undefined
      app.openTabs = answers
      // the export dialog's options and File › Open with reach the app
      const pdf = join(app.env.GLADOFFICE_HOME!, 'Saved.pdf')
      const exported = await client.callTool({
        name: 'live_document_export',
        arguments: { tabId: 't1', format: 'pdf', path: pdf, options: { bookmarks: false } },
      })
      expect(exported.isError, JSON.stringify(exported.content)).toBeFalsy()
      expect(app.calls.at(-1)!.input).toMatchObject({ options: { bookmarks: false } })
      await client.callTool({ name: 'live_file_open', arguments: { path: out, editor: 'code' } })
      expect(app.calls.at(-1)).toMatchObject({ tool: 'file_open', input: { editor: 'code' } })

      const refused = await client.callTool({
        name: 'live_tab_execute',
        arguments: { tabId: 't1', tool: 'x', input: {} },
      })
      expect(refused.isError).toBeFalsy()
      app.answer = () => ({ ok: false, code: 'forbidden', message: 'No.' })
      const denied = await client.callTool({ name: 'live_tabs_list', arguments: {} })
      expect(denied.isError).toBe(true)
      // the CLI's error envelope, the app's own code in detail.app_code
      expect(JSON.parse((denied.content as any)[0].text)).toEqual({
        status: 'error',
        tool: 'live_tabs_list',
        code: 'live_refused',
        exit_code: 1,
        message: 'No.',
        detail: { app_code: 'forbidden' },
      })
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })

  it('a session that ended never connects again by itself', async () => {
    app = await startFakeApp()
    const { client, close } = await mcpClient(app)
    try {
      await client.callTool({ name: 'live_connect', arguments: {} })
      app.closeTab()
      await new Promise((resolve) => setTimeout(resolve, 50))
      const gone = await client.callTool({ name: 'live_tabs_list', arguments: {} })
      expect(gone.isError).toBe(true)
      expect(JSON.parse((gone.content as any)[0].text)).toMatchObject({ code: 'live_unavailable' })
      expect(app.hellos).toEqual(['claude-code'])
      // only live_connect connects again
      await client.callTool({ name: 'live_connect', arguments: {} })
      const again = await client.callTool({ name: 'live_tabs_list', arguments: {} })
      expect(again.isError).toBeFalsy()
      expect(app.hellos).toEqual(['claude-code', 'claude-code'])
    } finally {
      await close()
    }
  })

  async function mcpClient(fake: FakeApp) {
    const ctx = createContext({ cwd: fake.env.GLADOFFICE_HOME!, env: fake.env, log: () => {} })
    const server = await createMcpServer(ctx)
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'claude-code', version: '9' })
    await client.connect(clientSide)
    return {
      client,
      close: async () => {
        await client.close()
        disposeContext(ctx)
      },
    }
  }

  it('a live save with a malformed path or tab is refused', async () => {
    // Codex r10 P2: never dropped, so never a write for the active tab
    app = await startFakeApp()
    const { client, close } = await mcpClient(app)
    try {
      await client.callTool({ name: 'live_connect', arguments: {} })
      const calls = app.calls.length
      const out = join(app.env.GLADOFFICE_HOME!, 'Saved.docx')
      for (const malformed of [
        { tabId: 't1', path: 42 },
        { tabId: 7, path: out },
        // Codex r11 P2: an empty tab is no tab, never the active one
        { tabId: '', path: out },
        { tabId: 't1', path: '' },
      ]) {
        const bad = await client.callTool({ name: 'live_document_save', arguments: malformed })
        expect(bad.isError).toBe(true)
        expect(JSON.parse((bad.content as any)[0].text)).toMatchObject({ code: 'invalid_argument' })
      }
      expect(app.calls.length).toBe(calls)
      expect(existsSync(out)).toBe(false)
    } finally {
      await close()
    }
  })

  it('a live export or Save As with a malformed tab or format is refused, and the file there keeps its bytes', async () => {
    // Codex r17 P3
    app = await startFakeApp()
    const { client, close } = await mcpClient(app)
    try {
      await client.callTool({ name: 'live_connect', arguments: {} })
      const calls = app.calls.length
      const out = join(app.env.GLADOFFICE_HOME!, 'Report.pdf')
      writeFileSync(out, '%PDF-1.7 kept')
      const bad = await client.callTool({
        name: 'live_document_export',
        arguments: { tabId: 7, format: 'pdf', path: out },
      })
      expect(bad.isError).toBe(true)
      expect(JSON.parse((bad.content as any)[0].text)).toMatchObject({ code: 'invalid_argument' })
      expect(app.calls.length).toBe(calls)
      expect(readFileSync(out, 'utf8')).toBe('%PDF-1.7 kept')
      // Codex r18 P3: a Save As whose format is no string
      const docx = join(app.env.GLADOFFICE_HOME!, 'Report.docx')
      writeFileSync(docx, 'kept docx')
      const as = await client.callTool({
        name: 'live_document_save_as',
        arguments: { tabId: 't1', format: 42, path: docx },
      })
      expect(as.isError).toBe(true)
      expect(JSON.parse((as.content as any)[0].text)).toMatchObject({ code: 'invalid_argument' })
      expect(app.calls.length).toBe(calls)
      expect(readFileSync(docx, 'utf8')).toBe('kept docx')
    } finally {
      await close()
    }
  })

  it('live_document_export refuses options that are not an object', async () => {
    app = await startFakeApp()
    const { client, close } = await mcpClient(app)
    try {
      await client.callTool({ name: 'live_connect', arguments: {} })
      const calls = app.calls.length
      const out = join(app.env.GLADOFFICE_HOME!, 'Take.flac')
      for (const options of ['{"bitrate":128}', null, [1], 0, '']) {
        const bad = await client.callTool({
          name: 'live_document_export',
          arguments: { tabId: 't1', format: 'flac', path: out, options },
        })
        expect(bad.isError, JSON.stringify(options)).toBe(true)
        expect(JSON.parse((bad.content as any)[0].text)).toMatchObject({ code: 'invalid_argument' })
      }
      expect(app.calls.length).toBe(calls)
      expect(existsSync(out)).toBe(false)
    } finally {
      await close()
    }
  })

  it('live_file_open refuses an empty editor with a path or a recent file', async () => {
    app = await startFakeApp()
    const { client, close } = await mcpClient(app)
    try {
      await client.callTool({ name: 'live_connect', arguments: {} })
      const calls = app.calls.length
      const file = join(app.env.GLADOFFICE_HOME!, 'Notes.md')
      writeFileSync(file, '# Notes\n')
      for (const where of [{ path: file }, { recentId: 'r1' }]) {
        const bad = await client.callTool({
          name: 'live_file_open',
          arguments: { ...where, editor: '' },
        })
        expect(bad.isError, JSON.stringify(where)).toBe(true)
        expect(JSON.parse((bad.content as any)[0].text)).toMatchObject({ code: 'invalid_argument' })
      }
      expect(app.calls.length).toBe(calls)
    } finally {
      await close()
    }
  })

  it('MCP live results carry pictures as image blocks and editor output as text', async () => {
    app = await startFakeApp()
    const { client, close } = await mcpClient(app)
    try {
      await client.callTool({ name: 'live_connect', arguments: {} })
      const output = JSON.stringify({ pages: [{ index: 0 }] })
      app.answer = ({ tool }): Reply =>
        tool === 'tab_execute'
          ? {
              ok: true,
              value: {
                output,
                summary: 'Rendered',
                images: [{ base64: 'anBlZw==', mime: 'image/jpeg' }],
              },
            }
          : {
              ok: true,
              value: {
                manifest: { domain: 'artboard', tools: [], systemPrompt: 'Edit.' },
                document: 'Design "Deck"',
                selection: null,
              },
            }
      const rendered = await client.callTool({
        name: 'live_tab_execute',
        arguments: { tabId: 't1', tool: 'render', input: {} },
      })
      // the output is the editor's own JSON, not a string inside JSON
      expect(rendered.content).toEqual([
        { type: 'text', text: output },
        { type: 'image', data: 'anBlZw==', mimeType: 'image/jpeg' },
      ])
      const inspected = await client.callTool({
        name: 'live_tab_inspect',
        arguments: { tabId: 't1' },
      })
      expect(inspected.content).toEqual([
        {
          type: 'text',
          text: JSON.stringify({
            manifest: { domain: 'artboard', tools: [], systemPrompt: 'Edit.' },
            selection: null,
          }),
        },
        { type: 'text', text: 'Design "Deck"' },
      ])
      app.answer = () => ({
        ok: true,
        value: { output: '{"applied":false}', summary: 'Rejected', isError: true },
      })
      const rejected = await client.callTool({
        name: 'live_tab_execute',
        arguments: { tabId: 't1', tool: 'design_apply', input: {} },
      })
      expect(rejected.isError).toBe(true)
      expect(rejected.content).toEqual([{ type: 'text', text: '{"applied":false}' }])
    } finally {
      await close()
    }
  })

  it('live_connect retries once when the page is still loading', async () => {
    app = await startFakeApp()
    liveTiming.retryMs = 10
    const { client, close } = await mcpClient(app)
    try {
      app.loading = 1
      const connected = await client.callTool({ name: 'live_connect', arguments: {} })
      expect(connected.isError).toBeFalsy()
      expect(app.hellos).toHaveLength(2)
      app.loading = 2
      const failed = await client.callTool({ name: 'live_connect', arguments: {} })
      expect(failed.isError).toBe(true)
      expect((failed.content as any)[0].text).toMatch(/still loading or reloading/)
    } finally {
      liveTiming.retryMs = 1500
      await close()
    }
  })
})
