// SPDX-License-Identifier: Apache-2.0
/**
 * The live operations `gladoffice live …` and the MCP `live_*` tools share
 * (docs/spec/browser-bridge.md, CLI): status, and the parts of the control that carry
 * file bytes, which the CLI turns into paths.
 */
import { basename } from 'node:path'
import { MAX_FILE_BYTES, type ClientInfo, type Json, type Reply } from '@gladoffice/bridge-protocol'
import {
  extension,
  readInput,
  realizedPath,
  resolveInput,
  resolveOutput,
  writeChecked,
  type PathContext,
} from '../fs'
import type { OwnTab } from '../open-files'
import { CliError, EXIT } from '../result'
import { LiveConnection, liveDirectory } from './client'
import { listEndpoints } from '@gladoffice/bridge-protocol/node'

export type JsonObject = { [key: string]: Json }

/** A refused control call: the control's own code goes to `detail.app_code`. */
export function refused(reply: Extract<Reply, { ok: false }>, suggestion?: string): CliError {
  return new CliError(
    EXIT.usage,
    reply.message,
    { app_code: reply.code },
    { reason: 'live_refused', ...(suggestion ? { suggestion } : {}) },
  )
}

/** `hello.client.name`: `GLADOFFICE_LIVE_CLIENT` when an agent host set it, else `name`. */
export const liveClientName = (env: NodeJS.ProcessEnv, name: string): string =>
  env.GLADOFFICE_LIVE_CLIENT || name

/** The endpoints, newest first, each with its GladOffice tabs. Asks the user nothing. */
export async function liveStatus(env: NodeJS.ProcessEnv, app?: string) {
  const all = await listEndpoints(liveDirectory(env))
  const chosen = app ? all.filter((e) => e.kind === app || String(e.pid) === app) : all
  const endpoints = []
  let unnamed = false
  for (const endpoint of chosen) {
    const { kind, pid, label, startedAt } = endpoint
    const row: JsonObject = { kind, pid, label, startedAt }
    try {
      const connection = await LiveConnection.open(env, String(pid))
      try {
        const pages = await connection.pages()
        unnamed ||= pages.some((page) => !page.title)
        row.pages = pages as unknown as Json
      } finally {
        connection.close()
      }
    } catch (error) {
      row.error = (error as Error).message
    }
    endpoints.push(row)
  }
  return {
    endpoints,
    ...(unnamed
      ? {
          hint: 'A page is named only after the user allows a connection: `gladoffice live tabs`, or live_connect and live_tabs_list, asks and lists its documents.',
        }
      : {}),
  }
}

/** A connection whose `hello` was welcomed. */
export class LiveSession {
  private constructor(
    readonly connection: LiveConnection,
    readonly app: JsonObject,
    readonly pageId: string | undefined,
  ) {}

  static async start(
    env: NodeJS.ProcessEnv,
    options: { app?: string; pageId?: string; client: ClientInfo },
  ): Promise<LiveSession> {
    // an agent host pins its agent's MCP server to one page (docs/spec/ai-acp.md)
    const app = options.app ?? (env.GLADOFFICE_LIVE_APP || undefined)
    const pageId = options.pageId ?? (env.GLADOFFICE_LIVE_PAGE || undefined)
    // and the run token an agent host gave its agent's MCP server (docs/spec/ai-acp.md)
    const token = env.GLADOFFICE_LIVE_TOKEN || undefined
    const client = {
      ...options.client,
      name: liveClientName(env, options.client.name),
      ...(token ? { token } : {}),
    }
    const connection = await LiveConnection.open(env, app)
    try {
      const welcome = await connection.hello(client, pageId)
      const { kind, pid, label } = connection.endpoint
      return new LiveSession(
        connection,
        {
          kind,
          pid,
          label,
          version: welcome.app.version,
          controlVersion: welcome.app.controlVersion,
        },
        welcome.pageId,
      )
    } catch (error) {
      connection.close()
      throw error
    }
  }

  get closed(): boolean {
    return this.connection.closed
  }

  call(tool: string, input: JsonObject, signal?: AbortSignal): Promise<Reply> {
    return this.connection.call(tool, input, signal)
  }

  /** The call's value; a refusal throws `live_refused`. */
  async value(tool: string, input: JsonObject, signal?: AbortSignal): Promise<JsonObject> {
    const reply = await this.call(tool, input, signal)
    if (!reply.ok) throw refused(reply)
    return reply.value as JsonObject
  }

  close(reason?: string): void {
    this.connection.close(reason)
  }
}

interface DeliveredFile {
  name: string
  mimeType: string
  size: number
  base64: string
}

/** `file_open` from a path: the CLI reads the file and sends its bytes. */
export async function openPath(
  session: LiveSession,
  input: { path: string; activate?: boolean; editor?: string },
  ctx: PathContext,
  signal?: AbortSignal,
): Promise<JsonObject> {
  const abs = resolveInput(input.path, ctx)
  const bytes = readInput(abs)
  if (bytes.byteLength > MAX_FILE_BYTES)
    throw new CliError(EXIT.file, `${abs} is larger than 64 MiB`, undefined, {
      reason: 'resource_limit',
    })
  return session.value(
    'file_open',
    {
      name: basename(abs),
      bytesBase64: Buffer.from(bytes).toString('base64'),
      // the tab keeps the real path to answer open_check (docs/spec/agent-connector.md)
      path: realizedPath(abs),
      ...(input.activate !== undefined ? { activate: input.activate } : {}),
      ...(input.editor !== undefined ? { editor: input.editor } : {}),
    },
    signal,
  )
}

/** The tab a call is for: the given one, else the active one, pinned for the calls that follow. */
async function pinTab(session: LiveSession, tabId: string | undefined, signal?: AbortSignal) {
  if (tabId) return tabId
  const { active } = await session.value('tabs_list', {}, signal)
  if (typeof active !== 'string')
    throw new CliError(EXIT.usage, 'no tab is active in GladOffice', undefined, {
      reason: 'live_refused',
      suggestion: 'pass a tab id from tabs_list',
    })
  return active
}

/**
 * Writes a delivered file to `path`. The extension must be the delivered file's, so a
 * docx never lands in report.odt (another format is `format`).
 */
async function writeDelivered(
  file: DeliveredFile,
  path: string,
  ctx: PathContext,
  own?: OwnTab,
): Promise<string> {
  const abs = resolveOutput(path, ctx)
  const want = extension(file.name)
  if (want && extension(abs) !== want)
    throw new CliError(
      EXIT.usage,
      `the tab delivered ${file.name}; give a path ending in .${want}`,
      { delivered: file.name },
      {
        reason: 'invalid_argument',
        suggestion: "change the path, or pass format for another of the tab's formats",
      },
    )
  await writeChecked(abs, Buffer.from(file.base64, 'base64'), {
    env: ctx.env,
    ...(own ? { own } : {}),
  })
  return abs
}

const fileFacts = (file: DeliveredFile) => ({
  name: file.name,
  mimeType: file.mimeType,
  size: file.size,
})

/**
 * `document_save` (no format) or `document_save_as` with `deliver: "bytes"`, written to
 * `path`, then `document_mark_saved` when the delivery carries a revision (the tab's own
 * format).
 */
export async function saveToPath(
  session: LiveSession,
  input: { tabId?: string; format?: string; path: string; as?: boolean },
  ctx: PathContext,
  signal?: AbortSignal,
): Promise<JsonObject> {
  const tabId = await pinTab(session, input.tabId, signal)
  const tool = input.as || input.format !== undefined ? 'document_save_as' : 'document_save'
  const delivered = await session.value(
    tool,
    { tabId, ...(input.format !== undefined ? { format: input.format } : {}), deliver: 'bytes' },
    signal,
  )
  const file = delivered.file as unknown as DeliveredFile
  // the tab being saved may write the path it has open itself
  const own: OwnTab | undefined =
    session.pageId !== undefined
      ? { pid: session.app.pid as number, pageId: session.pageId, tabId }
      : undefined
  const path = await writeDelivered(file, input.path, ctx, own)
  const result: JsonObject = { tabId, path, ...fileFacts(file) }
  const notices = (delivered.notices as string[] | undefined) ?? []
  if (notices.length) result.notices = notices
  if (Array.isArray(delivered.infoDropped)) result.infoDropped = delivered.infoDropped
  if (typeof delivered.revision !== 'string') {
    result.marked = false
    return result
  }
  const marked = await session.call(
    'document_mark_saved',
    { tabId, name: basename(path), revision: delivered.revision, path: realizedPath(path) },
    signal,
  )
  if (marked.ok) Object.assign(result, { marked: true, ...(marked.value as JsonObject) })
  else
    Object.assign(result, {
      marked: false,
      markError: { code: marked.code, message: marked.message },
    })
  return result
}

/** `document_export`: without `format` the formats, else the export written to `path`. */
export async function exportToPath(
  session: LiveSession,
  input: { tabId?: string; format?: string; path?: string; options?: JsonObject },
  ctx: PathContext,
  signal?: AbortSignal,
): Promise<JsonObject> {
  const tab: JsonObject = input.tabId ? { tabId: input.tabId } : {}
  if (input.format === undefined) return session.value('document_export', tab, signal)
  if (!input.path)
    throw new CliError(EXIT.usage, 'an export needs a path to write', undefined, {
      reason: 'missing_argument',
    })
  const request: JsonObject = { ...tab, format: input.format, deliver: 'bytes' }
  if (input.options) request.options = input.options
  const delivered = await session.value('document_export', request, signal)
  const file = delivered.file as unknown as DeliveredFile
  const result: JsonObject = {
    path: await writeDelivered(file, input.path, ctx),
    ...fileFacts(file),
  }
  // the Info fields the sound file could not hold, named (docs/format/gladaudio.md, One save
  // rule)
  if (Array.isArray(delivered.infoDropped)) result.infoDropped = delivered.infoDropped
  // what the export left out or changed (the dialog's notice)
  if (Array.isArray(delivered.notices)) result.notices = delivered.notices
  return result
}
