// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice export` (docs/spec/conversions.md, Export front door): what a file can become
 * and which command makes it, from the route tables; with --to, a thin dispatch to that
 * command. `guide export` prints every route from the same tables.
 */
import { basename, dirname, extname, join } from 'node:path'
import { categoryOf, conversions } from '@gladoffice/platform/conversions'
import { FEATURE_3D, FEATURE_BETA_FORMATS } from '@gladoffice/platform/features'
import { categoryShown, formatShown } from '../beta-formats'
import { flagString, type ParsedArgs } from '../args'
import { DEDICATED, dedicatedFor, type DedicatedCommand } from '../exports/dedicated'
import { SINGLE_PNG_NOTE, SLIDES_PDF_NOTE } from '../exports/design-routes'
import { EXPORT_AREAS } from '../exports/routes'
import { withOfficePassword } from '../formats/docx-password'
import { extension, resolveInput } from '../fs'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT } from '../result'
import { allRoutes, convertCommand, OFFICE_FAMILY } from './convert'
import { COMMAND_DEFS } from './export'

interface ExportFormat {
  format: string
  /** the command that makes it: `convert`, `render`, `music render`, `audio render`, `svg export` */
  command: string
  /** the MCP tool that makes it */
  tool: string
  /** a command line that makes it */
  run: string
  /** dedicated commands that make it too, with their own options */
  also?: string[]
  note?: string
}

const quoted = (path: string) => (/\s/.test(path) ? `"${path}"` : path)

function conversionNote(from: string, to: string): string | undefined {
  if (from === 'pptx' && to === 'pdf') return SLIDES_PDF_NOTE
  if (from === 'glad' && to === 'png') return SINGLE_PNG_NOTE
  // a macro-enabled deck or a template holds what its .pptx does
  if (to === 'zip')
    return ZIP_NOTE[OFFICE_FAMILY[from] ?? from] ?? 'The files of the archive in one ZIP.'
}

/** what a ZIP holds, by source: the same target name means different exports */
const ZIP_NOTE: Record<string, string> = {
  glad: 'A HyperFrames video composition (alias of hyperframes), not a website.',
  pptx: 'The slide pictures, one PNG per slide.',
  pdf: 'The page pictures, one 150 dpi PNG per page.',
  svg: 'The animation as PNG frames.',
}

function outName(d: DedicatedCommand, stem: string, to: string): string {
  return d.folder ? `${stem}-pages` : `${stem}.${d.ext?.[to] ?? to}`
}

/** every format a `.from` file becomes, a convert route first, then the dedicated commands */
function exportFormats(from: string, shown: string): ExportFormat[] {
  const stem = basename(shown, extname(shown))
  const formats: ExportFormat[] = (allRoutes()[from] ?? []).map((to) => {
    const also = dedicatedFor(from, to).map((d) => d.command)
    const note = conversionNote(from, to)
    return {
      format: to,
      command: 'convert',
      tool: 'convert',
      run: `gladoffice convert ${quoted(shown)} --to ${to}`,
      ...(also.length ? { also } : {}),
      ...(note ? { note } : {}),
    }
  })
  for (const d of DEDICATED.filter((d) => d.sources.includes(from)))
    for (const to of d.targets) {
      if (formats.some((f) => f.format === to)) continue
      const format = d.folder ? '' : ` --format ${to}`
      formats.push({
        format: to,
        command: d.command,
        tool: d.tool,
        run: `gladoffice ${d.command} ${quoted(shown)}${format} --out ${quoted(outName(d, stem, to))}`,
        ...(d.note ? { note: d.note } : {}),
      })
    }
  return formats
}

/** Whether an Office file opens only with a password; a wrong `password` is refused. */
const needsPassword = (input: string, password: string | undefined): Promise<boolean> =>
  withOfficePassword(input, password, async (asked) => asked).catch((err: unknown) => {
    if (err instanceof CliError && err.reason === 'missing_argument') return true
    throw err
  })

export const run: CommandDef['run'] = async (args, ctx) => {
  if (args.positionals.length > 1)
    throw new CliError(EXIT.usage, 'export takes one file', undefined, {
      reason: 'invalid_argument',
      suggestion:
        'convert several files with `gladoffice convert <files>... --to <format> --out <folder>`',
    })
  const shown = args.positionals[0]
  const input = resolveInput(shown, ctx, 'any')
  const from = extension(input)
  const formats = exportFormats(from, shown!)
  const to = flagString(args, 'to')?.toLowerCase().replace(/^\./, '')
  if (!formats.length || (to && !formats.some((f) => f.format === to)))
    throw new CliError(
      EXIT.usage,
      to ? `cannot export .${from} to .${to}` : `nothing exports .${from} files`,
      { supported: formats.map((f) => f.format) },
      {
        reason: 'unsupported',
        suggestion: formats.length
          ? `pick a format from detail.supported; \`gladoffice export ${quoted(shown!)}\` names the command for each`
          : 'run `gladoffice guide export` for every route',
      },
    )
  if (!to) {
    const encrypted = await needsPassword(input, flagString(args, 'password'))
    if (encrypted) for (const f of formats) f.run += ' --password <pw>'
    return {
      summary: [
        `${basename(input)} ${encrypted ? 'is encrypted and ' : ''}can become (${formats.length}):`,
        ...formats.map((f) => `  ${f.format}: ${f.run}${f.note ? ` (${f.note})` : ''}`),
      ].join('\n'),
      detail: { file: input, from, ...(encrypted ? { encrypted } : {}), formats },
    }
  }
  const entry = formats.find((f) => f.format === to)!
  if (entry.command === 'convert') {
    const takes = (convertCommand.options ?? []).map((o) => o.name)
    // an option only a dedicated command of this format takes (render --page) runs that command
    const extra = Object.keys(args.flags).filter((f) => !OWN.includes(f) && !takes.includes(f))
    const dedicated =
      extra.length > 0 &&
      dedicatedFor(from, to).find((d) => extra.every((f) => d.options.includes(f)))
    if (dedicated) return runDedicated(dedicated, input, to, args, ctx)
    refuseOthers(args, takes, 'convert')
    // the same flags, not a copy: what the route does not read is said (args.ts, watchFlags)
    args.flags.to = to
    return convertCommand.run({ positionals: [input], flags: args.flags }, ctx)
  }
  return runDedicated(
    DEDICATED.find((d) => d.command === entry.command)!,
    input,
    to,
    args,
    ctx,
  )
}

/** an option the command it runs does not take is an error, not ignored */
/** the options every run takes */
const OWN = ['to', 'out', 'force', 'json', 'help']

function refuseOthers(args: ParsedArgs, takes: readonly string[], command: string): void {
  const own = new Set([...OWN, ...takes])
  const others = Object.keys(args.flags).filter((f) => !own.has(f))
  if (others.length)
    throw new CliError(
      EXIT.usage,
      `${others.map((f) => `--${f}`).join(', ')} is not an option of ${command}`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: `run \`gladoffice help ${command.split(' ')[0]}\` for its options`,
      },
    )
}

function runDedicated(
  d: DedicatedCommand,
  input: string,
  to: string,
  args: ParsedArgs,
  ctx: CommandContext,
) {
  refuseOthers(args, d.options, d.command)
  const [name, verb] = d.command.split(' ')
  const { to: _to, ...flags } = args.flags
  const out =
    flagString(args, 'out') ?? join(dirname(input), outName(d, basename(input, extname(input)), to))
  return COMMAND_DEFS[name!]!.run(
    {
      positionals: verb ? [verb, input] : [input],
      flags: { ...flags, out, ...(d.folder ? {} : { format: to }) },
    },
    ctx,
  )
}

/** the command column: a command with no MCP tool of its own is reached through `export` */
const made = (d: DedicatedCommand) =>
  d.tool === 'export' ? `\`gladoffice export\` (runs ${d.command})` : `\`gladoffice ${d.command}\``

/**
 * `guide export`: every route as source → targets → command, the areas' notes, the
 * categories; the Beta formats' only with that switch on, `model` only with 3D
 */
export function exportGuide(withBeta = FEATURE_BETA_FORMATS, with3d = FEATURE_3D): string {
  const routes = allRoutes(withBeta)
  const sources = new Set([...Object.keys(routes), ...DEDICATED.flatMap((d) => d.sources)])
  const rows: string[] = []
  for (const from of [...sources].sort()) {
    const tos = routes[from] ?? []
    const regular = tos.filter((to) => !conversionNote(from, to))
    if (regular.length) rows.push(`| ${from} | ${regular.join(', ')} | \`gladoffice convert\` |`)
    for (const to of tos) {
      const note = conversionNote(from, to)
      if (note) rows.push(`| ${from} | ${to} | \`gladoffice convert\`. ${note} |`)
    }
    for (const d of DEDICATED.filter((d) => d.sources.includes(from))) {
      const only = d.targets.filter((to) => !tos.includes(to))
      if (only.length)
        rows.push(`| ${from} | ${only.join(', ')} | ${made(d)}${d.note ? ` (${d.note})` : ''} |`)
    }
  }
  // a file's category is its default editor's (categoryOf), as the batch picks it
  const categories = new Map<string, string[]>()
  for (const ext of new Set(conversions.flatMap((kind) => kind.opens))) {
    const category = categoryOf(`file.${ext}`)
    if (!category || !categoryShown(category, withBeta, with3d) || !formatShown(ext, withBeta))
      continue
    categories.set(category, [...(categories.get(category) ?? []), ext])
  }
  return [
    '# Exports',
    '',
    "What each source becomes and the command that makes it. `gladoffice export <file>` lists one file's formats with a command line for each; `gladoffice export <file> --to <format>` makes it. Where `convert` makes a format a dedicated command also makes (`music render`, `audio render`), the dedicated command has more options.",
    '',
    '| source | targets | command |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '## Notes',
    '',
    ...EXPORT_AREAS.flatMap((a) => a.notes).map((n) => `- ${n}`),
    '',
    '## Categories for several files',
    '',
    '`gladoffice convert <files>... --to <category>=<format> --out <folder>` picks a target per category (a comma list or one `--to` per category). A file belongs to the category of the editor that opens it:',
    '',
    ...[...categories].map(([category, exts]) => `- ${category}: ${exts.join(', ')}`),
  ].join('\n')
}
