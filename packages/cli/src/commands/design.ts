// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { checkResult } from '../check'
import {
  applyDesignOps,
  newErrors,
  blankDesign,
  checkDesign,
  describeDesign,
  DESIGN_CHECKS,
  designFromTemplate,
  loadTemplate,
  parseDesign,
  serializeDesign,
  type ArtboardDocument,
  type ElementSummary,
  type PageSummary,
} from '../formats/design'
import { applyTemplateTo, searchTemplates, writeContentTo } from '../formats/design-templates'
import { templateQuery } from '../../../artboard/src/agent/templates'
import { critiqueDesign, estimateLayouter } from '../../../artboard/src/agent/critic'
import { overlayPng } from '../formats/design-overlay'
import { outputDirectory } from '../formats/render'
import { assertAllowed, resolveInput, resolveOutput, writeOutput } from '../fs'
import { opSuggestion } from '../op-errors'
import { parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const KINDS = ['design', 'deck', 'site', 'app'] as const
const VERBS = ['read', 'apply', 'check', 'create', 'search', 'apply-template', 'write']

export const designCommand: CommandDef = {
  name: 'design',
  summary:
    'Read, edit, check or create a GladOffice design (.glad: the Design, Website & App and Slides documents): pages, elements with ids, geometry and text; a small op set; the template validator; search and apply templates; write a deck, design, website or app as content by role.',
  usage:
    'design read <file.glad> [--page n] | design apply <file.glad> --ops <file|-> [--dry-run] [--out <path>] [--force] | design check <file.glad> [--page n] [--overlay <dir>] | design create (--template <id|file.json> | --blank <WxH>) [--name <name>] [--kind <kind>] --out <file.glad> [--force] | design search <query> [--category c] [--kind k] [--limit n] | design apply-template <file.glad> --template <id|file.json> [--sample-content] [--out <path>] [--force] | design write <file.glad> --content <file|-> [--template <id|file.json>] [--out <path>] [--force]',
  options: [
    { name: 'page', value: 'n', description: 'read/check: only this 0-based page' },
    {
      name: 'overlay',
      value: 'dir',
      description:
        'check: write <stem>-check-p<page>.png for up to 4 pages with findings: a schematic of the page with rulers and every finding boxed and numbered',
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate and list what would change without writing' },
    {
      name: 'out',
      value: 'path',
      description:
        'apply/apply-template/write: write here instead of in place; create: the new .glad (required)',
    },
    { name: 'force', description: 'overwrite an existing --out file' },
    {
      name: 'template',
      value: 'id|file',
      description:
        'create/apply-template/write: a template id of the GladOffice library (in a repository checkout) or a template .json file',
    },
    {
      name: 'content',
      value: 'file',
      description:
        'write: the pages as JSON, {"topic"?, "pages": [{role?, title, subtitle, body, bullets, cta, stats, items, people, notes, …}]}, or "-" for stdin; a page without role gets one by the rules, or by Jev with GLADOFFICE_DECISIONS=jev and TYPESAFE_API_KEY or OPENROUTER_API_KEY',
    },
    {
      name: 'sample-content',
      description: "apply-template: take the template's pages with their sample content",
    },
    { name: 'category', value: 'id', description: 'search: only this catalogue category' },
    { name: 'limit', value: 'n', description: 'search: at most this many hits (default 8, 20)' },
    {
      name: 'blank',
      value: 'WxH',
      description: 'create: an empty one-page design of this size in px',
    },
    { name: 'name', value: 'name', description: 'create: the document name' },
    {
      name: 'kind',
      value: 'kind',
      description: `create --blank/search: ${KINDS.join(', ')} (decides export and presenting; default design)`,
    },
  ],
  async run(args, ctx) {
    const [verb, file] = args.positionals
    switch (verb) {
      case 'read':
        return read(file, args, ctx)
      case 'apply':
        return apply(file, args, ctx)
      case 'check':
        return check(file, args, ctx)
      case 'create':
        return create(args, ctx)
      case 'search':
        return search(file, args, ctx)
      case 'apply-template':
        return applyTemplate(file, args, ctx)
      case 'write':
        return write(file, args, ctx)
      default:
        throw new CliError(
          EXIT.usage,
          `expected "design ${VERBS.join('|')}"`,
          { supported: VERBS },
          {
            reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
            suggestion: 'run `gladoffice help design`',
          },
        )
    }
  },
}

function load(
  file: string | undefined,
  ctx: CommandContext,
): { path: string; doc: ArtboardDocument } {
  const path = resolveInput(file, ctx)
  return { path, doc: parseDesign(readFileSync(path, 'utf8'), path) }
}

/** `--page`: a 0-based page of the document, or undefined */
function pageFlag(args: ParsedArgs, doc: ArtboardDocument): number | undefined {
  const rawPage = flagString(args, 'page')
  if (rawPage === undefined) return undefined
  const only = Number(rawPage)
  if (!Number.isInteger(only) || only < 0 || only >= doc.pages.length) {
    throw new CliError(
      EXIT.usage,
      `--page out of range (0-${doc.pages.length - 1})`,
      { valid_range: [0, doc.pages.length - 1] },
      { reason: 'out_of_range' },
    )
  }
  return only
}

function read(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const { path, doc } = load(file, ctx)
  const only = pageFlag(args, doc)
  const summary = describeDesign(doc, only)
  const head = `${basename(path)}: "${summary.name}", ${summary.kind}, ${summary.width}x${summary.height}, ${summary.pageCount} page(s), ${summary.elementCount} element(s)${summary.fields.length ? `, fields: ${summary.fields.join(', ')}` : ''}`
  // the outline is the human output; --json carries the same as detail
  if (flagBool(args, 'json')) return { summary: head, detail: { ...summary } }
  return { summary: [head, ...outline(summary.pages)].join('\n') }
}

function outline(pages: PageSummary[]): string[] {
  const lines: string[] = []
  const fill = (f: unknown) => (typeof f === 'string' ? f : 'gradient')
  const walk = (els: ElementSummary[], depth: number) => {
    for (const el of els) {
      const parts = [
        `${'  '.repeat(depth)}${el.id} ${el.type}${el.shape ? ` ${el.shape}` : ''}`,
        `at ${el.x},${el.y} size ${el.width}x${el.height}${el.rotation ? ` rot ${el.rotation}` : ''}`,
      ]
      if (el.text !== undefined) parts.push(JSON.stringify(el.text), `${el.font} ${el.color}`)
      if (el.fill !== undefined) parts.push(`fill ${fill(el.fill)}`)
      if (el.stroke) parts.push(`stroke ${el.stroke}`)
      if (el.src) parts.push(el.src)
      lines.push(`    ${parts.join('  ')}`)
      if (el.children) walk(el.children, depth + 1)
    }
  }
  for (const p of pages) {
    lines.push(
      `  page ${p.index} (${p.id})${p.name ? ` "${p.name}"` : ''}${p.height ? ` height ${p.height}` : ''} background ${fill(p.background)}`,
    )
    walk(p.elements, 0)
  }
  return lines
}

function apply(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const { path, doc } = load(file, ctx)
  const { text, source } = readOpsInput(args, ctx)
  const ops = parseOpsArray(text, source)
  const result = applyDesignOps(doc, ops)
  if ('failure' in result) {
    const f = result.failure
    throw new CliError(
      EXIT.usage,
      `op ${f.index} (${f.op}) rejected: ${f.error}`,
      {
        failures: [f],
        batch: { total: ops.length, applied: 0, failed: 1, skipped: ops.length - f.index - 1 },
      },
      { reason: f.reason, suggestion: opSuggestion(f, 'design') },
    )
  }
  const issues = checkDesign(result.doc)
  const errors = issues.filter((i) => i.level === 'error')
  const check = {
    errors: errors.length,
    warnings: issues.length - errors.length,
    ...(issues.length ? { first: issues.slice(0, 5).map((i) => i.message) } : {}),
  }
  const detail = { ops: ops.length, records: result.records, check }
  if (flagBool(args, 'dry-run')) {
    return { summary: `dry run: ${ops.length} op(s) validated, nothing written`, detail }
  }
  // the ops must not make the design invalid; errors it already had may stay
  const before = checkDesign(doc).flatMap((i) => (i.level === 'error' ? [i.message] : []))
  const fresh = newErrors(
    before,
    errors.map((i) => i.message),
  )
  if (fresh.length)
    throw new CliError(
      EXIT.usage,
      `the ops leave the design invalid: ${fresh[0]}`,
      { ...detail, check: { ...check, new: fresh.slice(0, 10) } },
      { reason: 'op_rejected', suggestion: 'fix the ops; `--dry-run` shows the verdict' },
    )
  const out = flagString(args, 'out')
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  writeOutput(output, serializeDesign(result.doc))
  return {
    summary: `applied ${ops.length} op(s) to ${basename(output)}${errors.length ? `; ${errors.length} validation error(s), see detail.check` : ''}`,
    outputPath: output,
    detail: { ...detail, next: 'run `gladoffice design read` to confirm the result' },
  }
}

function check(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const path = resolveInput(file, ctx)
  let doc: ArtboardDocument
  try {
    doc = parseDesign(readFileSync(path, 'utf8'), path)
  } catch (err) {
    return checkResult(
      path,
      [{ code: 'parse', level: 'error', path: 'document', message: (err as Error).message }],
      DESIGN_CHECKS,
    )
  }
  const only = pageFlag(args, doc)
  // the critic (docs/spec/agent-editors.md, Design critic), measured with the estimate
  const issues = critiqueDesign(doc, {
    layouter: estimateLayouter,
    estimate: true,
    ...(only === undefined ? {} : { pages: [only] }),
  })
  const drafts = [
    ...checkDesign(doc),
    ...issues.map((i) => ({
      code: i.check,
      level: i.severity === 'warn' ? ('warning' as const) : i.severity,
      path: `page ${i.page}`,
      message: i.message,
      mark: i.n,
      ids: i.ids,
      box: i.box,
      fix: i.fix,
    })),
  ]
  const result = checkResult(path, drafts, DESIGN_CHECKS, CRITIC_NOTE)
  const dir = flagString(args, 'overlay')
  if (dir !== undefined) {
    const out = outputDirectory(dir, ctx)
    mkdirSync(out, { recursive: true })
    const stem = basename(path).replace(/\.[^.]+$/, '')
    const pages = [...new Set(issues.map((i) => i.page))].sort((a, b) => a - b).slice(0, 4)
    const files = pages.map((page) => {
      // each file checked itself: a link already at that name may point out of the roots
      const target = assertAllowed(join(out, `${stem}-check-p${page}.png`), ctx.env, 'write')
      writeOutput(target, overlayPng(doc, page, issues))
      return { page, path: target }
    })
    result.detail = { ...result.detail, files }
    result.outputPath = out
  }
  return result
}

const CRITIC_NOTE =
  'Layout findings measure text with per-script estimates (the app measures with the real fonts and the pixels behind text); mark numbers the --overlay boxes, box is [x, y, w, h] in page px.'

function create(args: ParsedArgs, ctx: CommandContext): CommandResult {
  const template = flagString(args, 'template')
  const blank = flagString(args, 'blank')
  if ((template === undefined) === (blank === undefined)) {
    throw new CliError(EXIT.usage, 'give exactly one of --template or --blank', undefined, {
      reason: template === undefined ? 'missing_argument' : 'invalid_argument',
    })
  }
  const kind = flagString(args, 'kind')
  if (kind !== undefined && !(KINDS as readonly string[]).includes(kind)) {
    throw new CliError(EXIT.usage, `--kind must be one of ${KINDS.join(', ')}`, undefined, {
      reason: 'invalid_argument',
    })
  }
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  const name = flagString(args, 'name')
  let doc: ArtboardDocument
  const detail: Record<string, unknown> = {}
  if (template !== undefined) {
    const t = loadTemplate(
      template,
      (p) => resolveInput(p, ctx),
      (p) => assertAllowed(p, ctx.env, 'read'),
    )
    const made = designFromTemplate(t)
    doc = made.doc
    if (name) doc.name = name
    if (kind) doc.kind = kind as ArtboardDocument['kind']
    detail.template = t.id
    if (made.missingAssets.length) {
      detail.missingAssets = made.missingAssets
      ctx.warn({
        code: 'images_missing',
        message: `${made.missingAssets.length} template image(s) were not found and became placeholders`,
        suggestion: 'set image sources with updateElement { "set": { "src": "data:…" } }',
      })
    }
  } else {
    doc = blankDesign(blank!, name, kind as ArtboardDocument['kind'] | undefined)
  }
  writeOutput(output, serializeDesign(doc))
  const s = describeDesign(doc)
  return {
    summary: `created ${basename(output)} (${s.width}x${s.height}, ${s.pageCount} page(s), ${s.elementCount} element(s))`,
    outputPath: output,
    detail: {
      ...detail,
      name: s.name,
      kind: s.kind,
      width: s.width,
      height: s.height,
      pages: s.pageCount,
      elements: s.elementCount,
      fields: s.fields,
      next: 'run `gladoffice design read` for the element ids, then `gladoffice design apply`',
    },
  }
}

/** `--template <id|file.json>` for apply-template and write */
function templateFlag(args: ParsedArgs, ctx: CommandContext) {
  const spec = flagString(args, 'template')
  return spec === undefined
    ? undefined
    : loadTemplate(
        spec,
        (p) => resolveInput(p, ctx),
        (p) => assertAllowed(p, ctx.env, 'read'),
      )
}

/** write the changed design in place or to --out */
function save(path: string, doc: ArtboardDocument, args: ParsedArgs, ctx: CommandContext) {
  const out = flagString(args, 'out')
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  const errors = checkDesign(doc).filter((i) => i.level === 'error')
  writeOutput(output, serializeDesign(doc))
  return { output, errors: errors.length }
}

async function search(
  query: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const q = templateQuery({
    query,
    category: flagString(args, 'category'),
    kind: flagString(args, 'kind'),
    limit: flagString(args, 'limit'),
  })
  if (typeof q === 'string')
    throw new CliError(EXIT.usage, q, undefined, {
      reason: query === undefined ? 'missing_argument' : 'invalid_argument',
    })
  const { hits, recommended, decisions, warning } = await searchTemplates(
    q,
    (id) =>
      loadTemplate(
        id,
        (p) => resolveInput(p, ctx),
        (p) => assertAllowed(p, ctx.env, 'read'),
      ),
    ctx.env,
  )
  if (warning) ctx.warn(warning)
  return {
    summary: hits.length
      ? [
          `${hits.length} template(s):`,
          ...hits.map(
            (h) =>
              `  ${h.id}  "${h.name}" ${h.category} ${h.width}x${h.height}, ${h.pages} page(s)${h.pageRoles ? `: ${h.pageRoles.map((r) => r ?? '-').join(' ')}` : ''}`,
          ),
          ...(recommended ? [`recommended: ${recommended}`] : []),
        ].join('\n')
      : 'no template matched: try fewer or other words',
    detail: {
      hits,
      ...(recommended ? { recommended } : {}),
      ...(decisions ? { decisions } : {}),
      next: 'apply one with `gladoffice design apply-template`, or lay out content with `gladoffice design write --template <id>`',
    },
  }
}

function applyTemplate(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): CommandResult {
  const { path, doc } = load(file, ctx)
  const template = templateFlag(args, ctx)
  if (!template)
    throw new CliError(EXIT.usage, 'missing --template <id|file.json>', undefined, {
      reason: 'missing_argument',
    })
  const result = applyTemplateTo(doc, template, flagBool(args, 'sample-content'))
  const { output, errors } = save(path, result.doc, args, ctx)
  return {
    summary: `applied the template ${template.id ?? template.name} to ${basename(output)}${result.detail.keptContent ? ', keeping its content' : ''}`,
    outputPath: output,
    detail: { template: template.id, ...result.detail, check: { errors } },
  }
}

async function write(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc } = load(file, ctx)
  const { text, source } = readOpsInput(args, ctx, 'content')
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch (err) {
    throw new CliError(
      EXIT.usage,
      `${source}: not valid JSON (${(err as Error).message})`,
      undefined,
      { reason: 'invalid_json' },
    )
  }
  const result = await writeContentTo(doc, input, templateFlag(args, ctx), ctx.env)
  if (result.warning) ctx.warn(result.warning)
  const { output, errors } = save(path, result.doc, args, ctx)
  return {
    summary: `wrote ${String(result.detail.slides)} slide(s) to ${basename(output)}`,
    outputPath: output,
    detail: {
      ...result.detail,
      check: { errors },
      next: 'run `gladoffice design read` to see the slides; text that did not fit is in the notes',
    },
  }
}
