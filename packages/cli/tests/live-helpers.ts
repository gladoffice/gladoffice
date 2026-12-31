// SPDX-License-Identifier: Apache-2.0
// A fake GladOffice endpoint for the live tests: a local socket that answers protocol v1
// the way the page bridge and the workspace control do (docs/spec/browser-bridge.md).
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createLineDecoder,
  encodeLine,
  message,
  type BridgeMessage,
  type Json,
  type OpenTab,
  type Reply,
  type ToolInfo,
} from '@gladoffice/bridge-protocol'
import {
  endpointAddress,
  ensureEndpointDirectory,
  removeEndpoint,
  writeEndpointManifest,
} from '@gladoffice/bridge-protocol/node'
import { strToU8, zipSync } from 'fflate'
import { afterAll } from 'vitest'
import { liveDirectory } from '../src/live/client'

/** A short home: macOS limits Unix socket paths to 104 bytes and its tmpdir is long. */
export function shortHome(): string {
  const home = mkdtempSync(process.platform === 'win32' ? join(tmpdir(), 'go-') : '/tmp/go-')
  homes.push(home)
  return home
}

const homes: string[] = []
// each test file loads its own copy of this module, so the homes go with that file's tests
afterAll(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

/** An environment whose endpoint directory is inside `home` on every system. */
export function liveEnv(home: string): NodeJS.ProcessEnv {
  return { GLADOFFICE_HOME: home, LOCALAPPDATA: join(home, 'AppData', 'Local') }
}

const object = (properties: Record<string, Json>, required?: string[]) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  ...(required ? { required } : {}),
})
const str = { type: 'string', minLength: 1 }

/** A slice of the control catalog, with its schemas' shape. */
export const FAKE_TOOLS: ToolInfo[] = [
  {
    name: 'tabs_list',
    effect: 'read',
    description: 'List the open tabs.',
    inputSchema: object({}),
  },
  {
    name: 'file_open',
    effect: 'edit',
    description: 'Open a file in a tab.',
    inputSchema: object({
      recentId: str,
      name: str,
      bytesBase64: str,
      activate: { type: 'boolean' },
      editor: str,
    }),
  },
  {
    name: 'document_version_history',
    effect: 'edit',
    destructive: true,
    description: 'List or restore a saved version.',
    inputSchema: object({ tabId: str, versionId: str }),
  },
  {
    name: 'document_save',
    effect: 'edit',
    destructive: true,
    description: 'Save the tab.',
    inputSchema: object({ tabId: str, deliver: { type: 'string', enum: ['picker', 'bytes'] } }),
  },
  {
    name: 'document_save_as',
    effect: 'edit',
    description: 'Save the tab to a new place.',
    inputSchema: object({
      tabId: str,
      format: str,
      deliver: { type: 'string', enum: ['picker', 'bytes'] },
    }),
  },
  {
    name: 'document_export',
    effect: 'edit',
    description: 'Export the tab.',
    inputSchema: object({
      tabId: str,
      format: str,
      options: { type: 'object' },
      deliver: { type: 'string', enum: ['picker', 'bytes'] },
    }),
  },
  {
    name: 'document_mark_saved',
    effect: 'edit',
    description: 'Mark the tab saved.',
    inputSchema: object({ tabId: str, name: str, revision: str }, ['tabId', 'name', 'revision']),
  },
  {
    name: 'tab_playback',
    effect: 'edit',
    description: 'Play, pause, stop or seek what a tab plays.',
    inputSchema: object(
      {
        tabId: str,
        action: { type: 'string', enum: ['play', 'pause', 'stop', 'seek'] },
        position: { type: 'number', minimum: 0 },
      },
      ['action'],
    ),
  },
  {
    name: 'tab_inspect',
    effect: 'read',
    description: "Read a tab's AI context.",
    inputSchema: object({ tabId: str }, ['tabId']),
  },
  {
    name: 'tab_execute',
    effect: 'edit',
    destructive: true,
    description: "Run one tool of a tab's catalog.",
    inputSchema: object({ tabId: str, tool: str, input: { type: 'object' } }, [
      'tabId',
      'tool',
      'input',
    ]),
  },
]

export interface FakeCall {
  tool: string
  input: Record<string, Json>
}

export interface FakeApp {
  env: NodeJS.ProcessEnv
  dir: string
  /** Every hello's client name. */
  hellos: string[]
  /** Every hello's pageId (undefined when it named none). */
  helloPages: (string | undefined)[]
  /** Every hello's client token (undefined when it sent none). */
  helloTokens: (string | undefined)[]
  calls: FakeCall[]
  /** Answers a call; the default plays a docs tab `t1` named Report.docx. */
  answer: (call: FakeCall) => Reply | Promise<Reply>
  /** How many list_tools to deny as a loading page does (control-unavailable). */
  loading: number
  /** The paths `open_check` asked about. */
  openChecks: string[]
  /** The page's title, as the endpoint tells it. */
  pageTitle: string
  /** The tabs that have `path` open; undefined leaves the check unanswered. */
  openTabs: (path: string) => OpenTab[] | undefined
  /** How long `open_check` waits before it answers (a slow app), ms. */
  openDelay: number
  /** The first answer, marked incomplete, of a browser with a busy tab; `openTabs` is then the whole one. */
  openPartly: OpenTab[] | undefined
  /** Sends bye to every connected client (the tab was closed). */
  closeTab(): void
  close(): Promise<void>
}

const ok = (value: Json): Reply => ({ ok: true, value })
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
/**
 * A minimal Word package the tab delivers: a real zip, since a save checks Office bytes before
 * its repair (ooxml-repair repairPackage), and one the repair leaves as it is.
 */
export const DOCX_BYTES = Buffer.from(
  zipSync(
    {
      '[Content_Types].xml': strToU8(
        `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      ),
      '_rels/.rels': strToU8(
        `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
      'word/document.xml': strToU8(
        `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>`,
      ),
    },
    { mtime: new Date(Date.UTC(2020, 0, 1)) },
  ),
)

function defaultAnswer({ tool, input }: FakeCall): Reply {
  switch (tool) {
    case 'tabs_list':
      return ok({ active: 't1', tabs: [{ id: 't1', kind: 'docs', title: 'Report.docx' }] })
    case 'document_save':
    case 'document_save_as': {
      const format = (input.format as string | undefined) ?? 'docx'
      const file = {
        name: `Report.${format}`,
        mimeType: 'application/octet-stream',
        size: DOCX_BYTES.byteLength,
        base64: DOCX_BYTES.toString('base64'),
      }
      return ok(
        format === 'docx'
          ? { file, notices: ['Comments were kept.'], revision: 'rev-1' }
          : { file, notices: [] },
      )
    }
    case 'document_mark_saved':
      return input.revision === 'rev-1'
        ? ok({ saved: true, name: input.name as string, dirty: false })
        : { ok: false, code: 'stale', message: 'Not the latest revision.' }
    case 'document_export':
      return input.format
        ? ok({
            file: {
              name: `Report.${input.format as string}`,
              mimeType: 'application/pdf',
              size: 4,
              base64: Buffer.from('%PDF').toString('base64'),
            },
          })
        : ok({ formats: [{ id: 'pdf', via: 'export' }] })
    case 'file_open':
      return ok({ tabId: 't2', kind: 'docs', title: input.name as string })
    default:
      return ok({ tool, input })
  }
}

/** Starts the fake app as a `desktop` endpoint of this process. */
export async function startFakeApp(home = shortHome()): Promise<FakeApp> {
  const env = liveEnv(home)
  const dir = liveDirectory(env)
  await ensureEndpointDirectory(dir)
  const sockets = new Set<Socket>()
  const app: FakeApp = {
    env,
    dir,
    hellos: [],
    helloPages: [],
    helloTokens: [],
    calls: [],
    answer: defaultAnswer,
    loading: 0,
    openChecks: [],
    openPartly: undefined,
    pageTitle: 'GladOffice',
    openTabs: () => [],
    openDelay: 0,
    closeTab() {
      for (const socket of sockets)
        socket.write(encodeLine(message({ type: 'bye', reason: 'page-closed' })))
    },
    async close() {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await removeEndpoint(dir, 'desktop', process.pid)
    },
  }
  const server: Server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    const send = (msg: BridgeMessage) => socket.write(encodeLine(msg))
    const decoder = createLineDecoder(async (result) => {
      if (!result.ok) return
      const msg = result.message
      switch (msg.type) {
        case 'pages':
          send(
            message({
              type: 'pages',
              ...(msg.id ? { id: msg.id } : {}),
              pages: [{ pageId: 'p1', title: app.pageTitle, focused: true }],
            }),
          )
          break
        case 'hello':
          app.hellos.push(msg.client.name)
          app.helloPages.push(msg.pageId)
          app.helloTokens.push(msg.client.token)
          send(
            message({
              type: 'welcome',
              ...(msg.id ? { id: msg.id } : {}),
              app: { kind: 'desktop', version: 'test', controlVersion: 1 },
              pageId: 'p1',
            }),
          )
          break
        case 'list_tools':
          if (app.loading > 0) {
            app.loading--
            send(
              message({
                type: 'denied',
                ...(msg.id ? { id: msg.id } : {}),
                reason: 'control-unavailable',
              }),
            )
            break
          }
          send(
            message({
              type: 'tools',
              ...(msg.id ? { id: msg.id } : {}),
              version: 1,
              tools: FAKE_TOOLS,
            }),
          )
          break
        case 'open_check': {
          app.openChecks.push(msg.path)
          const open = app.openTabs(msg.path)
          if (app.openPartly)
            send(
              message({ type: 'open_status', id: msg.id, open: app.openPartly, incomplete: true }),
            )
          const reply = () => {
            if (!socket.destroyed) send(message({ type: 'open_status', id: msg.id, open: open! }))
          }
          if (open && app.openDelay) setTimeout(reply, app.openDelay)
          else if (open) reply()
          break
        }
        case 'call': {
          const call = { tool: msg.tool, input: msg.input }
          app.calls.push(call)
          send(message({ type: 'result', id: msg.id, reply: await app.answer(call) }))
          break
        }
      }
    })
    socket.on('data', (data: Buffer) => decoder.push(data))
    socket.on('error', () => {})
  })
  const address = endpointAddress(dir, 'desktop', process.pid)
  await new Promise<void>((resolve) => server.listen(address, resolve))
  await writeEndpointManifest(dir, {
    kind: 'desktop',
    pid: process.pid,
    startedAt: Date.now(),
    label: 'Fake app',
  })
  return app
}
