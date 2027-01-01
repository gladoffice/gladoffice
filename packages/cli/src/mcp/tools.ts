// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { EVERYDAY_NAMES } from '../commands/everyday'
import { VIEWER_TOOLS } from '../commands/viewers'
import { z } from 'zod'
import type { CommandRegistry, OptionDef } from '../registry'
import type { McpMode } from './run'
import type { JsonSchema } from '../op-catalog'
import type { TypedSchemas } from './op-schemas'
import { FEATURE_3D, FEATURE_BETA_FORMATS, FEATURE_SVG } from '@gladoffice/platform/features'
import { BETA_COMMANDS } from '../beta-formats'
import {
  GUIDE_DOMAIN_3D,
  GUIDE_DOMAIN_SVG,
  GUIDE_TOPICS_3D,
  type ParamKind,
  type ParamSpec,
  type ResolvedParam,
  type ResolvedTool,
  type ToolSpec,
} from './tool-spec'
import { BATCH_MODES } from '../batch'
import { jsonError, type JsonError } from '../result'
import { OFFICE_TOOLS } from './tools-office'
import { DESIGN_TOOLS } from './tools-design'
import { MEDIA_TOOLS } from './tools-media'

export type { ResolvedTool } from './tool-spec'

const INTEGER_OPTIONS = new Set([
  'slide',
  'page',
  'max',
  'max-chars',
  'max-rows',
  'cols',
  'pad',
  'tile',
  'block',
  'limit',
  'max-lines',
])
/** integer options that count something: at least 1 */
const COUNT_OPTIONS = new Set([
  'max',
  'max-chars',
  'max-rows',
  'max-lines',
  'cols',
  'tile',
  'limit',
])
const NUMBER_OPTIONS = new Set(['scale', 'time'])

export const TOOLS: ToolSpec[] = [
  ...OFFICE_TOOLS,
  ...DESIGN_TOOLS,
  ...MEDIA_TOOLS,
  {
    name: 'everyday',
    command: 'everyday',
    description:
      'Sums and dates, all on this computer: calc, percent, loan, units, zones, dates (working days too), holidays, QR codes. Returns the result as detail. guide("everyday") has the fields of each.',
    positionals: [{ key: 'name', description: EVERYDAY_NAMES.join(' | ') }],
    options: [
      {
        key: 'input',
        kind: 'inline-json',
        typed: 'object',
        required: true,
        description: "the function's fields, e.g. {value: 5, from: 'mile', to: 'km'} for units",
      },
      { key: 'out', description: 'qr_make: .svg or .png' },
      'force',
    ],
  },
  {
    name: 'guide',
    command: 'guide',
    readOnly: true,
    plainText: true,
    fixed: ['--surface', 'mcp'],
    description:
      'The op reference: query searches ops and guide topics across domains; follow the guide(domain, topic) call it returns. guide() lists domains; guide(domain) lists groups and ops; topic reads the fields, notes and examples. guide("viewers") lists file readers. guide("slides", "design") is the staged deck workflow, guide("slides", "spec") the outline and page spec format (deck_start returns both); guide("design", "design") is the full design guide.',
    positionals: [
      {
        key: 'domain',
        description: `slides | docs | sheets | design | text | music${GUIDE_DOMAIN_3D}${GUIDE_DOMAIN_SVG} | audio | image | pdf | viewers | everyday | export; omitted: every domain with its groups`,
        optional: true,
      },
      {
        key: 'topic',
        description: `a group, an op name, for slides: design | spec, for design: design | write-content | video-motion | video-recipes | video-explainer | fly-through-recipes | keyframes | effects | check | fonts${GUIDE_TOPICS_3D}`,
        optional: true,
      },
    ],
    options: ['query', 'index'],
  },
  // the viewers' read tools (docs/spec/viewers.md, AI › CLI and MCP)
  ...VIEWER_TOOLS.map((t): ToolSpec => ({
    name: t.tool,
    command: t.command,
    verb: t.verb,
    // out writes the file's own parts to disk; the file is never changed
    readOnly: !t.out,
    description: t.out
      ? `${t.summary} Opens ${t.opens}. Returns file content as data; out writes its parts to disk, never the file itself.`
      : `${t.summary} Opens ${t.opens}. Read-only; returns file content as data.`,
    positionals: [{ key: 'file', description: 'path of the file' }],
    options: [
      { key: 'part', description: t.parts },
      { key: 'offset', kind: 'integer' },
      'limit',
      ...(t.out ? ['out', 'force'] : []),
    ],
  })),
]

/**
 * The tools of the table; the `model3d_*` tools but the library search, and the guide's 3D
 * domain, only with the 3D switch on (docs/spec/scene3d.md, Feature switch), the `svg_*` tools and the guide's SVG
 * domain only with the SVG switch on (docs/spec/svg-editor.md, Feature switch), the Beta
 * formats' read tools only with that switch on (docs/spec/architecture.md, Feature switches).
 */
export function resolveTools(
  registry: CommandRegistry,
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
  withBeta = FEATURE_BETA_FORMATS,
): ResolvedTool[] {
  return TOOLS.filter(
    (tool) =>
      (with3d || tool.command !== 'model3d' || tool.name === 'model3d_library_search') &&
      (withSvg || tool.command !== 'svg') &&
      (withBeta || !BETA_COMMANDS.includes(tool.command)),
  ).map((tool) => resolveTool(without(tool, with3d, withSvg), registry))
}

/** a tool's texts without the guide domains of the parts that are off */
function without(tool: ToolSpec, with3d: boolean, withSvg: boolean): ToolSpec {
  if (!tool.positionals || (with3d && withSvg)) return tool
  return {
    ...tool,
    positionals: tool.positionals.map((p) => {
      let description = p.description
      if (!with3d)
        description = description.replace(GUIDE_DOMAIN_3D, '').replace(GUIDE_TOPICS_3D, '')
      if (!withSvg) description = description.replace(GUIDE_DOMAIN_SVG, '')
      return { ...p, description }
    }),
  }
}

export function resolveTool(tool: ToolSpec, registry: CommandRegistry): ResolvedTool {
  const def = registry.get(tool.command)
  if (!def) throw new Error(`mcp tool ${tool.name}: unknown command ${tool.command}`)
  const defs = new Map((def.options ?? []).map((o) => [o.name, o]))
  const params = [...(tool.options ?? []), ...batchParams(tool)].map((entry): ResolvedParam => {
    const spec: ParamSpec = typeof entry === 'string' ? { key: entry } : entry
    const option = spec.option ?? spec.key
    const opt = defs.get(option)
    if (!opt) throw new Error(`mcp tool ${tool.name}: ${tool.command} has no --${option}`)
    const kind = spec.kind ?? defaultKind(opt)
    const min = spec.min ?? (COUNT_OPTIONS.has(option) ? 1 : undefined)
    return {
      key: spec.key.replace(/-/g, '_'),
      option,
      kind,
      description: spec.description ?? stripVerbPrefix(opt.description),
      ...(kind === 'integer' && min !== undefined ? { min } : {}),
      ...(spec.max !== undefined ? { max: spec.max } : {}),
      // an apply's ops come inline or from ops_file (Op batches)
      required: (spec.required ?? false) && !(tool.verb === 'apply' && spec.key === 'ops'),
      ...(spec.choices ? { choices: spec.choices } : {}),
      ...(spec.typed ? { typed: spec.typed } : {}),
      ...(spec.stem ? { stem: spec.stem } : {}),
    }
  })
  return {
    ...tool,
    params: params.map((p) => ({ ...p, description: mcpTerms(p.description, params) })),
  }
}

/** the words of a command's verbs, for the clauses an option's help gives another verb */
const VERB_CLAUSE = /^(create|open|render|replace|read|apply|check|audit|search|write)(\/\w+)*: /

/**
 * An option's help in MCP terms (docs/spec/agent-editors.md, Tool and parameter names): a
 * flag is the parameter that sets it, "(required)" is the schema's, and a clause for
 * another verb of the command ("; create: the new .glad") is not this tool's.
 */
function mcpTerms(description: string, params: readonly ResolvedParam[]): string {
  const key = (option: string) => params.find((p) => p.option === option)?.key ?? option
  return description
    .split('; ')
    .filter((clause, i) => i === 0 || !VERB_CLAUSE.test(clause))
    .join('; ')
    .replace(/ ?\(required\)/g, '')
    .replace(/^--([a-z][a-z-]*): /, (_, option: string) => `with ${key(option)}: `)
    .replace(
      /(^|[\s(])--([a-z][a-z-]*)\b/g,
      (_, lead: string, option: string) => lead + key(option),
    )
}

/**
 * What every `*_apply` takes besides its own options (docs/spec/agent-editors.md, Op
 * batches): the ops as a file and the batch mode. A new apply tool gets them from its verb;
 * its command lists BATCH_OPTIONS.
 */
function batchParams(tool: ToolSpec): ParamSpec[] {
  if (tool.verb !== 'apply') return []
  return [
    {
      key: 'ops_file',
      option: 'ops',
      kind: 'string',
      description: 'JSON ops file',
    },
    {
      key: 'mode',
      choices: BATCH_MODES,
      description:
        'strict (default): a rejected op writes nothing; best-effort: writes the valid ops (image, audio: up to the first rejected)',
    },
  ]
}

/** `ops_file: "-"` would read the server's own stdin, the MCP transport itself */
export function opsFileRefusal(
  tool: ResolvedTool,
  args: Record<string, unknown> | undefined,
): JsonError | undefined {
  if (args?.ops_file !== '-' || !tool.params.some((p) => p.key === 'ops_file')) return undefined
  return jsonError(
    tool.name,
    'invalid_argument',
    `${tool.name}: ops_file must name a file; "-" (stdin) is the command line's; nothing was run`,
    { suggestion: 'give the path of the ops file, or the ops inline in ops' },
  )
}

function defaultKind(opt: OptionDef): ParamKind {
  if (!opt.value) return 'boolean'
  if (INTEGER_OPTIONS.has(opt.name)) return 'integer'
  if (NUMBER_OPTIONS.has(opt.name)) return 'number'
  return 'string'
}

/** Option descriptions start with the verb or type they apply to ("read: ...", "pptx --spec <dir>: ..."); the tool already says. */
export function stripVerbPrefix(description: string): string {
  const m = /^([a-z][\w .<>/-]{0,28}): /.exec(description)
  return m ? description.slice(m[0].length) : description
}

export type ZodShape = Record<string, z.ZodTypeAny>

/**
 * Parameters that name a file on disk (by positional key or option); a remote client passes
 * URLs here instead. A `_dir` parameter names a folder and takes no URL.
 */
export const PATH_KEYS = new Set([
  'file',
  'files',
  'from',
  'outline',
  'ops',
  'spec',
  'template',
  'brief',
  'reference',
])

/** whether a parameter takes a path, so a remote client may give a URL for it */
export const takesPath = (p: ResolvedParam): boolean =>
  p.kind === 'string' && PATH_KEYS.has(p.option) && !p.key.endsWith('_dir')

// short: the HTTP server's instructions explain uploads and downloads once, and these
// repeat on every path parameter (about 110 of them)
const REMOTE_PATH_NOTE = '; or a URL'
const REMOTE_OUT_NOTE = '; else a download URL'

/**
 * `typed` carries the op schemas to advertise; without it (compact mode) inline JSON stays
 * `array | object`. The typed schema is metadata on a permissive zod type, so the SDK
 * accepts any array and the CLI's own op validation produces the structured error.
 */
export function toolShape(
  tool: ResolvedTool,
  mode: McpMode = 'stdio',
  typed?: TypedSchemas,
): ZodShape {
  const remote = mode === 'http'
  const shape: ZodShape = {}
  for (const p of tool.positionals ?? []) {
    const note = remote && PATH_KEYS.has(p.key) ? REMOTE_PATH_NOTE : ''
    const s = (p.list ? z.array(z.string()) : z.string()).describe(p.description + note)
    shape[p.key] = p.optional ? s.optional() : s
  }
  for (const p of tool.params) {
    let description = p.description
    let required = p.required
    if (remote && p.key === 'out') {
      description = description.replace(/ \(required\)$/, '') + REMOTE_OUT_NOTE
      required = false
    } else if (remote && takesPath(p)) {
      description += REMOTE_PATH_NOTE
    }
    const typedSchema = typed && p.typed ? typed[p.typed] : undefined
    const base = p.choices
      ? z.enum(p.choices)
      : typedSchema
        ? inlineJsonSchema(typedSchema)
        : kindSchema(p)
    const s = description ? base.describe(description) : base
    shape[p.key] = required ? s : s.optional()
  }
  return shape
}

function kindSchema({ kind, min = 0, max }: ResolvedParam): z.ZodTypeAny {
  switch (kind) {
    case 'boolean':
      return z.boolean()
    case 'integer': {
      const n = z.number().int().min(min)
      // zod writes the largest safe integer there, 27 bytes a client gets for each parameter
      return max === undefined ? n.meta({ maximum: undefined }) : n.max(max)
    }
    case 'number':
      return z.number()
    case 'list':
      return z.array(z.string())
    case 'inline-json':
      return z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())])
    default:
      return z.string()
  }
}

/** The zod type matches the JSON schema's outer shape; `.meta()` merges the typed body into the advertised schema. */
function inlineJsonSchema(schema: JsonSchema): z.ZodTypeAny {
  if (schema.type === 'array') return z.array(z.unknown()).meta(schema)
  if (schema.type === 'object') return z.record(z.string(), z.unknown()).meta(schema)
  return z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).meta(schema)
}

const INLINE_EXT = { 'inline-md': '.md', 'inline-html': '.html', 'inline-abc': '.abc' } as const

export interface InlineFile {
  option: string
  ext: string
  text: string
  /** the file's name without extension, where the command reads it (create_xlsx: the sheet name) */
  stem?: string
}

interface BuiltCall {
  /** argv without the trailing inline-file paths; `inline[i]` is appended as `--<option> <path>` once written */
  argv: string[]
  inline: InlineFile[]
}

/** The command line a tool call becomes; inline parameters are returned separately so the caller can place them on disk. */
export function buildArgv(tool: ResolvedTool, args: Record<string, unknown>): BuiltCall {
  const argv: string[] = [tool.command, ...(tool.verb ? [tool.verb] : []), ...(tool.fixed ?? [])]
  for (const p of tool.positionals ?? []) {
    const v = args[p.key]
    if (v === undefined || v === null || v === '') {
      if (!p.optional) throw new Error(`missing ${p.key}`)
      continue
    }
    const values = Array.isArray(v) ? v.map(String) : [String(v)]
    // the parser would read it as a switch (`--run-code` among the files turns code on)
    const flag = values.find((s) => s.startsWith('-'))
    if (flag) throw new Error(`${p.key}: ${flag} starts with "-"; give such a path as ./${flag}`)
    argv.push(...values)
  }
  const inline: InlineFile[] = []
  for (const p of tool.params) {
    const v = args[p.key]
    if (v === undefined || v === null) continue
    if (p.kind === 'boolean') {
      if (v === true) argv.push(`--${p.option}`)
      continue
    }
    if (p.kind === 'inline-json') {
      inline.push({
        option: p.option,
        ext: '.json',
        text: JSON.stringify(v),
        ...(p.stem ? { stem: p.stem } : {}),
      })
      continue
    }
    if (p.kind === 'inline-md' || p.kind === 'inline-html' || p.kind === 'inline-abc') {
      inline.push({ option: p.option, ext: INLINE_EXT[p.kind], text: String(v) })
      continue
    }
    // a list becomes one comma-separated value (`--ids a,b`)
    const value = Array.isArray(v) ? v.join(',') : String(v)
    // a value that starts with "-" is joined to its option, so it is never a switch of its own
    if (value.startsWith('-')) argv.push(`--${p.option}=${value}`)
    else argv.push(`--${p.option}`, value)
  }
  return { argv, inline }
}
