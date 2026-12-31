// SPDX-License-Identifier: Apache-2.0
/**
 * MCP wording (docs/spec/agent-editors.md, Guides per surface): every result, guide and
 * hint the server returns names MCP tools, never `gladoffice …` commands. A command in
 * backticks becomes its tool call (`gladoffice slides check deck/outline.json --json` →
 * slides_check {"file":"deck/outline.json"}), found from the tool table itself, so the
 * wording cannot drift from what the tools take. Document content (texts, cells, blocks)
 * is never rewritten.
 */
import type { ResolvedTool } from './tools'

/** Result fields that carry the document's own content: left exactly as read. */
const CONTENT_KEYS = new Set([
  'text',
  'html',
  'markdown',
  'content',
  'cells',
  'values',
  'rows',
  'data',
  'runs',
  'paragraphs',
  'formula',
])

/** Flags that only shape the command line's own output. */
const CLI_ONLY_FLAGS = new Set(['json', 'surface'])

/** The app assistant's tools a result may still name, and the MCP tool to use instead. */
const IN_APP_RESULT: [string, string][] = [
  ['get_document_context', 'docs_read'],
  ['read_blocks', 'docs_read'],
  ['read_revisions', 'docs_read with revisions'],
  ['read_notes', 'docs_read with notes'],
  ['check_accessibility', 'docs_check'],
  // the shared template and picture tools keep their in-app names (agent-editors.md, Shared catalogs)
  ['template_search', 'design_templates'],
  ['apply_template', 'design_apply_template'],
  ['write_content', 'design_write'],
  ['picture_search', 'design_pictures'],
  ['sound_search', 'guide("audio", "sounds") with query'],
]

/** A tool's name in a sentence, not one in a path: a file may be called read_notes.docx. */
const inText = (name: string) => new RegExp(`(?<![\\w./\\\\-])${name}(?![\\w/\\\\-]|\\.\\w)`, 'g')

const IN_APP_NAME =
  /_context|read_(?:blocks|revisions|notes)|check_accessibility|template_search|apply_template|write_content|picture_search|sound_search/

/** Placeholders for inline JSON and text, written `[…]` and `"…"` (callText). */
const INLINE_JSON = '\u0000json\u0000'
const INLINE_TEXT = '\u0000text\u0000'

interface McpCall {
  tool: string
  args: Record<string, unknown>
  /** flags the tool does not take */
  unknown: string[]
}

/** Shell-like words: quotes group, and are removed. */
function words(command: string): string[] {
  const out: string[] = []
  for (const m of command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) out.push(m[1] ?? m[2] ?? m[3]!)
  return out
}

/** The tool a `gladoffice …` command line is, with its arguments; null when no tool is. */
export function commandToCall(command: string, tools: ResolvedTool[]): McpCall | null {
  const argv = words(command.trim())
  if (argv[0] === 'gladoffice') argv.shift()
  const [name, verb] = argv
  const fixedOk = (t: ResolvedTool) =>
    (t.fixed ?? []).every((token, i, all) => {
      if (!token.startsWith('--')) return true
      if (CLI_ONLY_FLAGS.has(token.slice(2))) return true
      const at = argv.indexOf(token)
      const value = all[i + 1]
      return at >= 0 && (value === undefined || value.startsWith('--') || argv[at + 1] === value)
    })
  const candidates = tools
    .filter((t) => t.command === name && (!t.verb || t.verb === verb) && fixedOk(t))
    .sort(
      (a, b) =>
        Number(!!b.verb) - Number(!!a.verb) || (b.fixed?.length ?? 0) - (a.fixed?.length ?? 0),
    )
  const tool = candidates[0]
  if (!tool) return null
  const rest = argv.slice(tool.verb ? 2 : 1)
  const fixed = new Set((tool.fixed ?? []).filter((t) => t.startsWith('--')).map((t) => t.slice(2)))
  const args: Record<string, unknown> = {}
  const unknown: string[] = []
  const positionals = [...(tool.positionals ?? [])]
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i]!
    if (!word.startsWith('--')) {
      if (positionals[0]?.list) {
        ;((args[positionals[0].key] ??= []) as string[]).push(word)
        continue
      }
      const p = positionals.shift()
      if (p) args[p.key] = word
      else unknown.push(word)
      continue
    }
    const flag = word.slice(2)
    if (fixed.has(flag)) {
      i++
      continue
    }
    if (CLI_ONLY_FLAGS.has(flag)) continue
    const param = tool.params.find((p) => p.option === flag)
    const next = rest[i + 1]
    const hasValue = next !== undefined && !next.startsWith('--')
    if (!param) {
      unknown.push(word)
      continue
    }
    if (param.kind === 'boolean') {
      args[param.key] = true
      continue
    }
    if (param.kind !== 'string' && param.kind.startsWith('inline')) {
      // over MCP the ops, spec or text go inline, not as a file
      if (hasValue) i++
      if (tool.name === 'create_pptx' && param.key === 'spec') {
        if (hasValue && !next.endsWith('.json') && !next.startsWith('<')) args.spec_dir = next
        else args.spec = { pages: INLINE_JSON }
      } else args[param.key] = param.kind === 'inline-json' ? INLINE_JSON : INLINE_TEXT
      continue
    }
    if (hasValue) {
      i++
      const number = Number(next)
      args[param.key] =
        (param.kind === 'integer' || param.kind === 'number') && Number.isFinite(number)
          ? number
          : next
    } else args[param.key] = `<${param.key}>`
  }
  return { tool: tool.name, args, unknown }
}

/** A tool call as the guides write it: `name {"key":"value"}`, inline JSON as `[…]`. */
function callText(call: McpCall): string {
  if (!Object.keys(call.args).length) return call.tool
  const args = JSON.stringify(call.args)
    .split(JSON.stringify(INLINE_JSON))
    .join('[…]')
    .split(JSON.stringify(INLINE_TEXT))
    .join('"…"')
  return `${call.tool} ${args}`
}

/**
 * The text with each backticked `gladoffice …` command as its MCP tool call. A command no
 * tool runs keeps its words and says so; the other commands of this server never need one.
 */
export function mcpWording(text: string, tools: ResolvedTool[]): string {
  // a usage line is a whole command without backticks
  const whole = /^gladoffice ([^`\n]+)$/.exec(text.trim())
  const usage = whole && commandToCall(whole[1]!, tools)
  if (usage) return callText(usage)
  let out = text.replace(/`gladoffice ([^`]+)`/g, (whole, command: string) => {
    const call = commandToCall(command, tools)
    return call ? `\`${callText(call)}\`` : whole
  })
  for (const [name, tool] of IN_APP_RESULT) out = out.replace(inText(name), tool)
  return out
}

/** A result envelope with its hints, messages and guides in MCP wording (content untouched). */
export function mcpEnvelope<T>(
  value: T,
  tools: ResolvedTool[],
  terms?: (text: string) => string,
  key = '',
): T {
  if (CONTENT_KEYS.has(key)) return value
  if (typeof value === 'string') {
    const text =
      value.includes('gladoffice') || IN_APP_NAME.test(value) ? mcpWording(value, tools) : value
    const message = [
      'message',
      'suggestion',
      'hint',
      'note',
      'notes',
      'truncated',
      'withheld',
    ].includes(key)
    return (terms && message ? terms(text) : text) as T
  }
  if (key && key !== 'detail' && key !== 'warnings') terms = undefined
  if (Array.isArray(value)) return value.map((v) => mcpEnvelope(v, tools, terms, key)) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, mcpEnvelope(v, tools, terms, k)]),
    ) as T
  return value
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A command message as the MCP tool's caller sees it: a file the server wrote for an inline
 * parameter is that parameter's name (never the server's scratch path), and a command-line
 * flag of the tool is its parameter in backticks (`--force` → `force`).
 */
export function mcpMessageTerms(params: { option: string; key: string }[], scratchDir: string) {
  // the first parameter of an option names it (ops, not its ops_file alternative)
  const byOption = new Map<string, string>()
  for (const p of params) if (!byOption.has(p.option)) byOption.set(p.option, p.key)
  const mode = params.some((p) => p.key === 'mode')
  const scratch = new RegExp(`${escapeRegExp(scratchDir)}[\\\\/][^\\s:"'\`]*`, 'g')
  const flags = (text: string) =>
    text
      // `--mode best-effort` is the tool's mode value
      .replace(/(^|[\s(])--mode (strict|best-effort)\b/g, (whole, lead: string, value: string) =>
        mode ? `${lead}\`mode: "${value}"\`` : whole,
      )
      .replace(/(^|[\s(])--([a-z][a-z-]*)\b/g, (whole, lead: string, option: string) => {
        const key = byOption.get(option)
        if (key) return `${lead}\`${key}\``
        return whole
      })
  return (text: string) =>
    text
      .replace(scratch, (path) => {
        // an inline parameter's file is <option>-<id>.<ext>; a named one keeps its file name
        const name = path.split(/[\\/]/).pop() ?? ''
        const option = /^([a-z][a-z-]*)-[0-9a-f]{8}\.\w+$/.exec(name)?.[1]
        return (option && byOption.get(option)) ?? name
      })
      // a backticked span is a command or value quoted whole: its flags stay as written
      .split(/(`[^`]*`)/)
      .map((part, i) => (i % 2 ? part : flags(part)))
      .join('')
}
