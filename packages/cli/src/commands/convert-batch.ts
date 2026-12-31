// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice convert` on several files (docs/spec/conversions.md, Batch convert in the CLI
 * and MCP): paths and globs the CLI expands itself, `--to <ext>` for all or `--to
 * <category>=<ext>` per category, each through the single-file route, into the
 * `--out` folder; several at once in worker threads (native-compute.md, Multi-core batch). A
 * file with no route is skipped with the refusal's reason.
 */
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { categoryOf, conversions } from '@gladoffice/platform/conversions'
import { mapLimited } from '@gladoffice/platform/map-limited'
import type { Recipe } from '@gladoffice/platform/recipes'
import { recipeFormat } from '../formats/recipe'
import { jobWeight } from './convert-pool'
import { flagString, flagStrings, type ParsedArgs } from '../args'
import { assertAllowed, guardInputs, landsOnInput, resolveInput, sameFile } from '../fs'
import { isPackagePath } from '../package-folder'
import type { CommandContext } from '../registry'
import { CliError, EXIT, newerFormatError, type CommandResult, type ErrorReason } from '../result'
import { categoryShown } from '../beta-formats'

export type ConvertFile = (
  input: string,
  to: string,
  out: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
) => Promise<{ output: string; detail: Record<string, unknown> }>

const GLOB = /[*?]/
const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory()

/** whether this call is a batch; one input with a file --out (or none) is the single-file route */
export function isBatch(args: ParsedArgs, ctx: CommandContext): boolean {
  const out = flagString(args, 'out')
  return (
    args.positionals.length > 1 ||
    args.positionals.some((p) => GLOB.test(p)) ||
    flagStrings(args, 'to').some((to) => /[=,]/.test(to)) ||
    // an --out folder, but not the folder form of a .gladdoc or .gladsheet (package-folder.ts)
    (!!out &&
      !isPackagePath(out, '.gladdoc') &&
      !isPackagePath(out, '.gladsheet') &&
      (/[\\/]$/.test(out) || isFolder(resolve(ctx.cwd, out))))
  )
}

/** a glob as a regular expression over a `/`-separated relative path: `**`, `*` and `?` */
function globRegExp(pattern: string): RegExp {
  let source = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!
    if (c === '*' && pattern[i + 1] === '*') {
      const slash = pattern[i + 2] === '/'
      source += slash ? '(?:.*/)?' : '.*'
      i += slash ? 2 : 1
    } else if (c === '*') source += '[^/]*'
    else if (c === '?') source += '[^/]'
    else source += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${source}$`, process.platform === 'win32' ? 'i' : '')
}

function walk(dir: string, deep: boolean, found: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isFile()) found.push(path)
    else if (deep && entry.isDirectory() && !entry.isSymbolicLink()) walk(path, deep, found)
  }
}

/** the files a pattern names, sorted; the CLI expands it itself so it works on every shell */
export function expandGlob(pattern: string, cwd: string): string[] {
  // Windows takes either separator; a pattern is matched with `/`
  const slashed = process.platform === 'win32' ? pattern.replaceAll('\\', '/') : pattern
  const parts = slashed.split('/')
  const first = parts.findIndex((part) => GLOB.test(part))
  const base = resolve(cwd, parts.slice(0, first).join('/') || '.')
  const rest = parts.slice(first).join('/')
  if (!isFolder(base)) return []
  const matcher = globRegExp(rest)
  const found: string[] = []
  walk(base, rest.includes('**') || rest.includes('/'), found)
  return found.filter((path) => matcher.test(relative(base, path).split(sep).join('/'))).sort()
}

/** `--to pdf`, `--to docs=pdf --to sheets=csv` or `--to docs=pdf,sheets=csv` */
function parseTargets(values: string[]): { all?: string; byCategory: Map<string, string> } {
  const categories = new Set(
    conversions.map((entry) => entry.category).filter((category) => categoryShown(category)),
  )
  const byCategory = new Map<string, string>()
  let all: string | undefined
  for (const item of values.flatMap((value) => value.split(','))) {
    const [left, right] = item
      .split('=')
      .map((part) => part.trim().toLowerCase().replace(/^\./, ''))
    if (right === undefined) {
      if (left) all = left
      continue
    }
    if (!categories.has(left as never) || !right)
      throw new CliError(
        EXIT.usage,
        `--to ${item}: ${right ? `unknown category ${left}` : 'missing format'}`,
        { categories: [...categories] },
        {
          reason: 'invalid_argument',
          suggestion: 'name a category from detail.categories, as in --to docs=pdf',
        },
      )
    byCategory.set(left!, right)
  }
  return { ...(all ? { all } : {}), byCategory }
}

/** A file the batch did not convert: its error code and message, as an error envelope says them. */
interface Skipped {
  input: string
  code: ErrorReason
  message: string
  suggestion?: string
}

/**
 * How the batch converts its files: `run` gives each job's outcome in the jobs' order, one at
 * a time or several at once in worker threads (docs/spec/native-compute.md, Multi-core batch).
 */
export interface BatchRunner {
  run<T, R>(
    jobs: readonly T[],
    each: (job: T) => Promise<R>,
    weigh?: (job: T) => number,
  ): Promise<R[]>
  convert: ConvertFile
  close?(): Promise<void>
}

export const serialRunner = (convert: ConvertFile): BatchRunner => ({
  run: (jobs, each) => mapLimited(jobs, 1, each),
  convert,
})

export async function runBatch(
  args: ParsedArgs,
  ctx: CommandContext,
  runner: BatchRunner,
  recipe?: Recipe,
): Promise<CommandResult> {
  try {
    return await batch(args, ctx, runner, recipe)
  } finally {
    await runner.close?.()
  }
}

async function batch(
  args: ParsedArgs,
  ctx: CommandContext,
  runner: BatchRunner,
  recipe?: Recipe,
): Promise<CommandResult> {
  const targets = parseTargets(flagStrings(args, 'to'))
  if (!recipe && !targets.all && !targets.byCategory.size)
    throw new CliError(EXIT.usage, 'missing --to <format>', undefined, {
      reason: 'missing_argument',
    })
  const outSpec = flagString(args, 'out')
  if (!outSpec)
    throw new CliError(EXIT.usage, 'missing --out <folder> for several files', undefined, {
      reason: 'missing_argument',
      suggestion: 'pass --out <folder>; it is created when missing',
    })
  const outDir = resolve(ctx.cwd, outSpec)
  assertAllowed(outDir, ctx.env, 'write')
  if (existsSync(outDir) && !isFolder(outDir))
    throw new CliError(
      EXIT.usage,
      `--out must be a folder for several files: ${outDir}`,
      undefined,
      {
        reason: 'invalid_argument',
      },
    )
  mkdirSync(outDir, { recursive: true })

  const skipped: Skipped[] = []
  const inputs: string[] = []
  for (const spec of args.positionals) {
    const matches = GLOB.test(spec) ? expandGlob(spec, ctx.cwd) : [resolve(ctx.cwd, spec)]
    if (!matches.length)
      skipped.push({ input: spec, code: 'file_not_found', message: 'no file matches' })
    for (const path of matches) if (!inputs.includes(path)) inputs.push(path)
  }
  if (!inputs.length && !skipped.length)
    throw new CliError(EXIT.usage, 'missing <file> argument', undefined, {
      reason: 'missing_argument',
    })

  // planned in input order first: targets and unique names (a.pdf, a-2.pdf) as a serial run
  // the inputs in the out folder are taken too: --force never writes over a file of the batch
  const taken = new Set(
    inputs
      .filter((input) => sameFile(dirname(input), outDir))
      .map((input) => basename(input).toLowerCase()),
  )
  // nor over one through a link in the out folder, nor over the recipe
  const sources = [...inputs, ...(recipe ? [resolve(ctx.cwd, flagString(args, 'recipe')!)] : [])]
  guardInputs(sources)
  const given = { ...args, batch: { sources, recipe } }
  const isTaken = (name: string) =>
    taken.has(name.toLowerCase()) || landsOnInput(join(outDir, name))
  const planned = inputs.map((input) => {
    const made = recipe && recipeFormat(recipe.steps, input)
    if (made && 'skip' in made) return { input, skip: made.skip }
    const category = categoryOf(basename(input))
    const to = made
      ? (made.convertTo ?? made.ext)
      : ((category && targets.byCategory.get(category)) ?? targets.all)
    if (!to)
      return {
        input,
        skip: category ? `no --to for its category ${category}` : 'no GladOffice kind opens it',
      }
    const stem = basename(input, extname(input))
    let name = `${stem}.${to}`
    for (let n = 2; isTaken(name); n++) name = `${stem}-${n}.${to}`
    taken.add(name.toLowerCase())
    return { input, to, out: join(outDir, name) }
  })
  const jobs = planned.flatMap((job) => ('to' in job ? [job] : []))
  let started = 0
  type Outcome = { done: Awaited<ReturnType<ConvertFile>> } | { failure: CliError }
  const outcomes = await runner.run(
    jobs,
    async ({ input, to, out }): Promise<Outcome> => {
      ctx.log(`${++started} of ${jobs.length}: ${basename(input)}`)
      try {
        const file = resolveInput(input, ctx, 'any')
        return { done: await runner.convert(file, to!, out!, given, ctx) }
      } catch (error) {
        return {
          failure:
            error instanceof CliError
              ? error
              : // a file made with a newer GladOffice keeps its own code (result.ts)
                (newerFormatError(error) ??
                new CliError(
                  EXIT.conversion,
                  error instanceof Error ? error.message : String(error),
                )),
        }
      }
    },
    (job) => jobWeight(job.input, job.to!),
  )

  // reported in input order, whatever order the files finished in
  const converted: { input: string; output: string }[] = []
  const files: string[] = []
  let first: CliError | undefined
  for (const job of planned) {
    if (!('to' in job)) {
      skipped.push({ input: job.input, code: 'unsupported', message: job.skip })
      continue
    }
    const outcome = outcomes[jobs.indexOf(job)]!
    if ('done' in outcome) {
      const { output, detail } = outcome.done
      converted.push({ input: job.input, output })
      // a route that writes several files (page pictures) lists them; a remote client gets each
      files.push(...((detail.files as string[] | undefined) ?? [output]))
      continue
    }
    const { failure } = outcome
    first ??= failure
    skipped.push({
      input: job.input,
      code: failure.reason,
      message: failure.message,
      ...(failure.suggestion ? { suggestion: failure.suggestion } : {}),
    })
  }
  const detail = { converted, skipped, files }
  if (!converted.length) {
    throw new CliError(EXIT.usage, `nothing converted: ${skipped.length} file(s) skipped`, detail, {
      reason: first?.reason ?? 'unsupported',
      suggestion: 'see detail.skipped for the reason of each file',
    })
  }
  if (skipped.length)
    ctx.warn({
      code: 'files_skipped',
      message: `${skipped.length} file(s) were skipped (detail.skipped)`,
    })
  return {
    // some files skipped: partial, as a best-effort apply (conversions.md, Export front door)
    ...(skipped.length ? { status: 'partial' as const } : {}),
    summary: `converted ${converted.length} file(s) into ${outDir}${skipped.length ? `, skipped ${skipped.length}` : ''}`,
    outputPath: outDir,
    detail,
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const CONVERT_BATCH_WARNING_CODES = ['files_skipped'] as const
