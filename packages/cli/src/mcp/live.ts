// SPDX-License-Identifier: Apache-2.0
/**
 * The MCP `live_*` tools (docs/spec/browser-bridge.md, CLI): `live_status` and
 * `live_connect` are always listed; `live_connect` registers one `live_<tool>` per
 * workspace control tool from the live catalog and notifies the client. Nothing
 * connects before the model asks, so starting a harness never prompts the user.
 */
import type { McpServer, RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { Json, ToolInfo } from '@gladoffice/bridge-protocol'
import { VERSION } from '../cli'
import type { PathContext } from '../fs'
import { CONTROL_UNAVAILABLE, unavailable } from '../live/client'
import { withOpenScope } from '../open-files'
import { CliError, EXIT, jsonError, toJsonError, type Warning } from '../result'
import { strictInput, unknownParameters } from './strict'
import {
  exportToPath,
  liveStatus,
  liveClientName,
  LiveSession,
  openPath,
  refused,
  saveToPath,
  type JsonObject,
} from '../live/ops'

const CLI_NAME = 'gladoffice CLI'
const APP = z
  .string()
  .optional()
  .describe('Which app: web, desktop or a process id from live_status (default: the newest)')

export const LIVE_STATIC_TOOLS = ['live_status', 'live_connect'] as const
/** How long `live_connect` waits before it tries a loading page again (tests shorten it). */
export const liveTiming = { retryMs: 1500 }

type Schema = { [key: string]: Json }
const PATH: Schema = {
  type: 'string',
  minLength: 1,
  description: 'Path of the file on this computer (absolute, or relative to the working directory)',
}

/** The bytes-shaped tools take paths here; everything else is the control's own schema. */
function liveTool(tool: ToolInfo): { description: string; inputSchema: Schema } {
  const schema = tool.inputSchema as { properties?: Schema; required?: string[] }
  const properties = { ...((schema.properties as Schema | undefined) ?? {}) }
  let required = schema.required ? [...schema.required] : undefined
  let description = tool.description
  const without = (...names: string[]) => names.forEach((name) => delete properties[name])
  switch (tool.name) {
    case 'file_open':
      without('name', 'bytesBase64')
      properties.path = PATH
      description =
        'Open a file in a new tab and wait until its editor has started: path (read here) or recentId from recent_list; editor picks another of its Open with choices.'
      break
    case 'document_save':
    case 'document_save_as':
      without('deliver')
      properties.path = { ...PATH, description: 'Where to write the file (any path).' }
      required = [...(required ?? []), 'path']
      description =
        tool.name === 'document_save'
          ? "Write the tab's file to path in its own format; the tab is then saved under that name."
          : 'Write the tab to path, optionally in another of its Save As formats (tabs_list saveFormats); in its own format the tab is then saved under that name.'
      break
    case 'document_export':
      without('deliver')
      properties.path = { ...PATH, description: 'Where to write the export (with format).' }
      description =
        "Export or convert the tab without changing it: without format, lists the formats; with format, writes the file to path, with the export dialog's options."
      break
  }
  return {
    description,
    inputSchema: {
      ...(tool.inputSchema as Schema),
      properties,
      ...(required ? { required } : {}),
    },
  }
}

/** MCP hints of a mirrored tool: read-only, or destructive when the control marks it so. */
function liveAnnotations(tool: ToolInfo): {
  readOnlyHint: boolean
  destructiveHint: boolean
  openWorldHint: false
} {
  const readOnly = tool.effect === 'read'
  return {
    readOnlyHint: readOnly,
    destructiveHint: !readOnly && tool.destructive === true,
    openWorldHint: false,
  }
}

const text = (value: unknown): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
})
const failure = (value: unknown): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: JSON.stringify(value) }],
})
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

/**
 * A control answer as MCP content (docs/spec/browser-bridge.md, CLI): an editor's output
 * as its own text and its pictures as image blocks, a tab's document text apart from its
 * manifest; anything else one JSON text block.
 */
function liveResult(tool: string, value: unknown): CallToolResult {
  const v = record(value)
  if (tool === 'tab_execute' && v && typeof v.output === 'string') {
    const content: CallToolResult['content'] = [
      { type: 'text', text: v.output || String(v.summary ?? '') },
    ]
    for (const image of Array.isArray(v.images) ? v.images : []) {
      const { base64, mime } = record(image) ?? {}
      if (typeof base64 === 'string' && typeof mime === 'string')
        content.push({ type: 'image', data: base64, mimeType: mime })
    }
    return v.isError === true ? { isError: true, content } : { content }
  }
  if (tool === 'tab_inspect' && v && typeof v.document === 'string') {
    const { document, ...rest } = v
    return {
      content: [
        { type: 'text', text: JSON.stringify(rest) },
        { type: 'text', text: document },
      ],
    }
  }
  return text(value)
}

/**
 * The string fields of a call the CLI writes for: one given that is no string is refused,
 * never dropped, so a malformed `tabId` never picks the active tab (docs/spec/browser-bridge.md);
 * an empty one is malformed too
 */
function stringArgs(args: Record<string, unknown>, keys: readonly string[]) {
  const given: Record<string, string> = {}
  for (const key of keys) {
    const value = args[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || value === '')
      throw new CliError(EXIT.usage, `${key} must be a non-empty string`, undefined, {
        reason: 'invalid_argument',
      })
    given[key] = value
  }
  return given
}

/** Every live error is the CLI's error envelope (docs/spec/agent-connector.md, Results and errors). */
function errorResult(tool: string, error: unknown): CallToolResult {
  if (error instanceof CliError) return failure(toJsonError(tool, error))
  return failure(jsonError(tool, 'conversion_failed', (error as Error).message))
}

/** Each write has its own open-file scope and warnings: the server's scope lasts for its whole life. */
async function written(
  ctx: PathContext,
  write: () => Promise<JsonObject>,
): Promise<CallToolResult> {
  const warnings: Warning[] = []
  const warn = (warning: Warning) => void warnings.push(warning)
  const value = await withOpenScope({ env: ctx.env, warn, mcp: true }, write)
  return text(warnings.length ? { ...value, warnings } : value)
}

/** Registers `live_status` and `live_connect`; the mirrored tools follow a connection. */
export function registerLiveTools(server: McpServer, ctx: PathContext): void {
  let session: LiveSession | undefined
  const mirrored = new Map<string, RegisteredTool>()

  const clientName = () =>
    liveClientName(ctx.env, server.server.getClientVersion()?.name || CLI_NAME)

  const open = async (choice: { app?: string; pageId?: string }) => {
    session?.close()
    session = undefined
    session = await LiveSession.start(ctx.env, {
      ...(choice.app ? { app: choice.app } : {}),
      ...(choice.pageId ? { pageId: choice.pageId } : {}),
      client: { name: clientName(), version: VERSION },
    })
    return session.connection.listTools()
  }

  const connect = async (choice: { app?: string; pageId?: string }) => {
    let listed: Awaited<ReturnType<typeof open>>
    try {
      listed = await open(choice)
    } catch (error) {
      // a page that is (re)loading has no control yet: once more after a moment
      if (!(error instanceof CliError) || error.detail?.denied !== CONTROL_UNAVAILABLE) throw error
      session?.close()
      await new Promise((resolve) => setTimeout(resolve, liveTiming.retryMs))
      listed = await open(choice)
    }
    const { tools } = listed
    const names = new Set(tools.map((tool) => `live_${tool.name}`))
    for (const [name, registered] of mirrored)
      if (!names.has(name)) {
        registered.remove()
        mirrored.delete(name)
      }
    for (const tool of tools) {
      const name = `live_${tool.name}`
      if (mirrored.has(name)) mirrored.get(name)!.remove()
      const { description, inputSchema } = liveTool(tool)
      mirrored.set(
        name,
        server.registerTool(
          name,
          {
            description,
            // the control validates the input again; the schema is advertised as it is, closed
            inputSchema: z.looseObject({}).meta({ additionalProperties: false, ...inputSchema }),
            annotations: liveAnnotations(tool),
          },
          async (args, extra) => {
            const known = Object.keys((inputSchema.properties as Schema | undefined) ?? {})
            const unknown =
              inputSchema.additionalProperties === undefined ||
              inputSchema.additionalProperties === false
                ? unknownParameters(name, args, known)
                : undefined
            if (unknown) return failure(unknown)
            return run(tool.name, args as JsonObject, extra.signal, name)
          },
        ),
      )
    }
    return { session: session!, tools }
  }

  const run = async (tool: string, args: JsonObject, signal: AbortSignal, name: string) => {
    try {
      // never connects again by itself (docs/spec/browser-bridge.md, CLI)
      if (!session || session.closed)
        throw unavailable(
          'not connected to GladOffice: the tab closed or reloaded, or the connection ended',
          'call live_connect again',
        )
      const live = session
      switch (tool) {
        case 'file_open': {
          if (typeof args.path === 'string' && args.recentId !== undefined)
            return failure(jsonError(name, 'invalid_argument', 'Give either path or recentId.'))
          // a recent file goes to the app as given: an empty editor is refused here first
          const editor = stringArgs(args, ['editor'])
          if (typeof args.path === 'string')
            return text(
              await openPath(
                live,
                {
                  path: args.path,
                  ...(typeof args.activate === 'boolean' ? { activate: args.activate } : {}),
                  ...editor,
                },
                ctx,
                signal,
              ),
            )
          break
        }
        case 'document_save':
        case 'document_save_as':
          return await written(ctx, () =>
            saveToPath(
              live,
              {
                ...stringArgs(args, ['tabId', 'format']),
                path: stringArgs(args, ['path']).path ?? '',
                as: tool === 'document_save_as',
              },
              ctx,
              signal,
            ),
          )
        case 'document_export':
          if (args.options !== undefined && !record(args.options))
            throw new CliError(EXIT.usage, 'options must be an object', undefined, {
              reason: 'invalid_argument',
            })
          return await written(ctx, () =>
            exportToPath(
              live,
              {
                ...stringArgs(args, ['tabId', 'format', 'path']),
                ...(args.options !== undefined ? { options: args.options as JsonObject } : {}),
              },
              ctx,
              signal,
            ),
          )
      }
      const reply = await live.call(tool, args, signal)
      return reply.ok ? liveResult(tool, reply.value) : errorResult(name, refused(reply))
    } catch (error) {
      return errorResult(name, error)
    }
  }

  server.registerTool(
    'live_status',
    {
      description:
        'List the GladOffice apps running on this computer (browser tabs through the extension, the desktop app) and their open pages, without asking the user. Then live_connect.',
      inputSchema: strictInput({ app: APP }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      const unknown = unknownParameters('live_status', args, ['app'])
      if (unknown) return failure(unknown)
      try {
        const status = await liveStatus(ctx.env, args.app)
        return text({
          ...status,
          connected:
            session && !session.closed
              ? { app: session.app, pageId: session.pageId ?? null, client: clientName() }
              : null,
        })
      } catch (error) {
        return errorResult('live_status', error)
      }
    },
  )

  server.registerTool(
    'live_connect',
    {
      description:
        "Connect to the GladOffice app the user has open (the user approves once per page load). Adds the live_* tools: the workspace (live_tabs_list, live_file_open, live_document_save, live_document_save_as, live_document_export, undo and redo, live_find_control and live_show_control to point the user at a control…) and each tab's own tools through live_tab_inspect and live_tab_execute.",
      inputSchema: strictInput({
        app: APP,
        page_id: z
          .string()
          .optional()
          .describe('A page id from live_status (default: the last focused tab)'),
      }),
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      const unknown = unknownParameters('live_connect', args, ['app', 'page_id'])
      if (unknown) return failure(unknown)
      try {
        const { session: live, tools } = await connect({
          ...(args.app ? { app: args.app } : {}),
          ...(args.page_id ? { pageId: args.page_id } : {}),
        })
        return text({
          app: live.app,
          pageId: live.pageId ?? null,
          tools: tools.map((tool) => `live_${tool.name}`),
        })
      } catch (error) {
        return errorResult('live_connect', error)
      }
    },
  )
}
