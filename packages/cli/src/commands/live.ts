// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { VERSION } from '../cli'
import { resolveInput } from '../fs'
import {
  exportToPath,
  liveStatus,
  LiveSession,
  openPath,
  refused,
  saveToPath,
  type JsonObject,
} from '../live/ops'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import { didYouMean } from '../suggest'

/** Subcommand, its arguments and what it does: the help and the dispatch share it. */
const SUBCOMMANDS: [string, string, string][] = [
  ['status', '', 'the running GladOffice apps and their tabs (asks the user nothing)'],
  ['tools', '', 'the workspace control tools with their input schemas'],
  ['tabs', '', 'the open tabs (tabs_list)'],
  [
    'open',
    '<path> [--editor kind]',
    'open a file of this computer in a new tab (--editor: another of its Open with choices)',
  ],
  [
    'save',
    '<tab> <path> [--format f]',
    'write the tab to path (in its own format the tab is then saved; --format: another of its Save As formats)',
  ],
  [
    'export',
    '<tab> <format> <path> [--options json]',
    "write an export or converted copy of the tab (--options: the export dialog's, as document_export takes them)",
  ],
  [
    'inspect',
    '<tab>',
    "the tab's AI context: its own tools, text and selection, and a `look` for the next `live run`",
  ],
  [
    'run',
    '<tab> <tool> <json> [--look id]',
    "run one of the tab's tools (from inspect) with its input; an edit needs the `look` of what you read last (every run answers with one)",
  ],
  ['call', '<tool> [json]', 'call any workspace control tool (from tools) with its input'],
]

/** The calls that read or edit a document as an AI (docs/spec/agent-rpc.md, Places). */
const LOOKS = ['tab_inspect', 'tab_execute']

const CLIENT = 'gladoffice CLI'
const USAGE = SUBCOMMANDS.map(([name, args]) => `live ${name}${args ? ` ${args}` : ''}`).join(' | ')

export const liveCommand: CommandDef = {
  name: 'live',
  summary: [
    'Work in the GladOffice app the user has open (the browser tab through the GladOffice extension, or the desktop app), through its workspace control: the same operations as the MCP live_* tools. The first command after a page load asks the user to allow "gladoffice CLI". Each command is one connection, so each `live run` is its own AI run (undo it with `live call tab_undo_run`). Prints the control\'s answer as JSON.',
    ...SUBCOMMANDS.map(([name, args, what]) => `  live ${name}${args ? ` ${args}` : ''}: ${what}`),
    'JSON arguments may be @file to read them from a file.',
  ].join('\n'),
  usage: `${USAGE} [--app <kind|pid>] [--page-id <id>]`,
  options: [
    {
      name: 'app',
      value: 'kind|pid',
      description:
        'which app: web, desktop or a process id from `live status` (default: the newest)',
    },
    {
      name: 'page-id',
      value: 'id',
      description: 'which GladOffice tab, a page id from `live status` (default: the last focused)',
    },
    {
      name: 'format',
      value: 'f',
      description: "save: another of the tab's Save As formats (tabs saveFormats)",
    },
    {
      name: 'editor',
      value: 'kind',
      description:
        "open: another editor of the file's Open with choices, such as docs for a .md file",
    },
    {
      name: 'look',
      value: 'id',
      description:
        'run, call: the `look` of the `live inspect` or `live run` you read last; an edit is refused when the user changed something after it',
    },
    {
      name: 'options',
      value: 'json',
      description:
        'export: the export dialog\'s choices, such as {"bitrate":128} or {"resolution":720,"fps":30} (@file reads them from a file)',
    },
  ],
  async run(args, ctx) {
    const [sub, ...rest] = args.positionals
    const known = SUBCOMMANDS.map(([name]) => name)
    if (!sub || !known.includes(sub)) {
      const guess = sub ? didYouMean(sub, known) : undefined
      throw new CliError(
        EXIT.usage,
        sub ? `unknown live subcommand: ${sub}` : 'live needs a subcommand',
        { supported: known },
        {
          reason: sub ? 'invalid_argument' : 'missing_argument',
          suggestion: guess ? `did you mean \`live ${guess}\`?` : 'run `gladoffice help live`',
        },
      )
    }
    for (const [flag, verb] of [
      ['format', 'save'],
      ['editor', 'open'],
      ['options', 'export'],
    ])
      if (flagBool(args, flag!) && sub !== verb)
        throw new CliError(EXIT.usage, `--${flag} applies to \`live ${verb}\``, undefined, {
          reason: 'invalid_argument',
        })
    if (flagBool(args, 'look') && sub !== 'run' && sub !== 'call')
      throw new CliError(EXIT.usage, '--look applies to `live run` and `live call`', undefined, {
        reason: 'invalid_argument',
      })
    const app = flagString(args, 'app')
    if (sub === 'status') return output(await liveStatus(ctx.env, app), args)
    const need = (count: number) => {
      const spec = SUBCOMMANDS.find(([name]) => name === sub)![1]
      const required = spec.split(' ').filter((part) => part.startsWith('<')).length
      if (rest.length < required || rest.length > count)
        throw new CliError(EXIT.usage, `usage: gladoffice live ${sub} ${spec}`, undefined, {
          reason: rest.length < required ? 'missing_argument' : 'invalid_argument',
        })
    }
    need({ tools: 0, tabs: 0, open: 1, save: 2, export: 3, inspect: 1, run: 3, call: 2 }[sub]!)
    // `--editor=` would otherwise read as no flag and open in the default editor
    for (const name of ['editor', 'options', 'look'])
      if (flagString(args, name) === '')
        throw new CliError(EXIT.usage, `--${name} needs a value`, undefined, {
          reason: 'invalid_argument',
        })
    const page = flagString(args, 'page-id')
    const tool = { inspect: 'tab_inspect', run: 'tab_execute', call: rest[0]! }[sub]
    // each command is a connection of its own: what one AI has read goes from command to command
    // by this token, and never to another AI of the same computer
    const look = tool && LOOKS.includes(tool) ? (flagString(args, 'look') ?? newLook()) : undefined
    const session = await LiveSession.start(ctx.env, {
      ...(app ? { app } : {}),
      ...(page ? { pageId: page } : {}),
      client: { name: CLIENT, version: VERSION, ...(look ? { token: look } : {}) },
    })
    try {
      const answer = await perform(session, sub, rest, args, ctx)
      return output(look ? { ...(answer as JsonObject), look } : answer, args)
    } finally {
      session.close()
    }
  },
}

async function perform(
  session: LiveSession,
  sub: string,
  rest: string[],
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<unknown> {
  const [a, b, c] = rest as [string, string, string]
  switch (sub) {
    case 'tools':
      return session.connection.listTools()
    case 'tabs':
      return session.value('tabs_list', {})
    case 'open': {
      const editor = flagString(args, 'editor')
      return openPath(session, { path: a, ...(editor ? { editor } : {}) }, ctx)
    }
    case 'save': {
      const format = flagString(args, 'format')
      const saved = await saveToPath(
        session,
        { tabId: a, path: b, ...(format ? { format } : {}) },
        ctx,
      )
      // without --json stdout stays one JSON value; the answer carries them anyway
      if (!flagBool(args, 'json')) return saved
      for (const notice of (saved.notices as string[] | undefined) ?? [])
        ctx.warn({ code: 'save_notice', message: notice })
      if (saved.markError)
        ctx.warn({
          code: 'not_marked_saved',
          message: `the file was written but the tab was not marked saved: ${(saved.markError as JsonObject).message}`,
        })
      return saved
    }
    case 'export': {
      const options = flagString(args, 'options')
      return exportToPath(
        session,
        {
          tabId: a,
          format: b,
          path: c,
          ...(options !== undefined ? { options: jsonArg(options, ctx) } : {}),
        },
        ctx,
      )
    }
    case 'inspect':
      return session.value('tab_inspect', { tabId: a })
    case 'run':
      return callTool(session, 'tab_execute', { tabId: a, tool: b, input: jsonArg(c, ctx) }, args)
    default:
      return callTool(session, a, b === undefined ? {} : jsonArg(b, ctx), args)
  }
}

async function callTool(session: LiveSession, tool: string, input: JsonObject, args: ParsedArgs) {
  const reply = await session.call(tool, input)
  if (reply.ok) return reply.value
  const blind = tool === 'tab_execute' && reply.code === 'stale' && !flagString(args, 'look')
  const how = `run \`gladoffice live inspect ${String(input.tabId)}\` and pass its look: --look <id>`
  throw refused(reply, blind ? how : undefined)
}

const newLook = () => randomUUID().slice(0, 8)

/** A JSON object argument, or `@file` holding one. */
function jsonArg(text: string, ctx: CommandContext): JsonObject {
  const source = text.startsWith('@')
    ? readFileSync(resolveInput(text.slice(1), ctx), 'utf8')
    : text
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch (error) {
    throw new CliError(EXIT.usage, `not JSON: ${(error as Error).message}`, undefined, {
      reason: 'invalid_json',
    })
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CliError(EXIT.usage, 'the input must be a JSON object', undefined, {
      reason: 'invalid_json',
    })
  return value as JsonObject
}

/** Pretty JSON for people and harnesses; with --json the usual envelope, the answer as detail. */
function output(value: unknown, args: ParsedArgs): CommandResult {
  if (flagBool(args, 'json')) return { summary: 'ok', detail: value as Record<string, unknown> }
  return { summary: JSON.stringify(value, null, 2) }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const LIVE_WARNING_CODES = ['not_marked_saved', 'save_notice'] as const
