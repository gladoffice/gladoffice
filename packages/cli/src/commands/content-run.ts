// SPDX-License-Identifier: Apache-2.0
// `content` (docs/spec/site-content.md, 10): the entries of a website's repository, by the core of the
// content manager.
import { PublishError } from '@gladoffice/cloud-storage/site'
import { isBranchName, isRepository, repositoryIn } from '@gladoffice/platform/github-place'
import {
  CONFIG_FILE,
  contentsOf,
  type Collection,
  type SingleFile,
  type SiteConfig,
} from '@gladoffice/site-content/config'
import {
  DataError,
  localNow,
  newValues,
  readEntry,
  withoutEmpty,
  writeEntry,
  type Data,
} from '@gladoffice/site-content/entry'
import {
  entriesIn,
  localeOf,
  newEntryPath,
  shownValue,
  unhidden,
} from '@gladoffice/site-content/files'
import { NotChangeable, withGiven } from '@gladoffice/site-content/given'
import { columnsOf, listedFile, rowsOf, searchRows, sortRows } from '@gladoffice/site-content/list'
import {
  ContentConflict,
  MAX_TEXTS,
  openContent,
  type OpenContent,
} from '@gladoffice/site-content/repository'
import { problemsIn, type Problem } from '@gladoffice/site-content/validate'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult, type ErrorReason } from '../result'
import { githubAccess, githubRefusal, usage } from './publish-refusal'

export const CONTENT_WARNING_CODES = ['truncated', 'invalid_config'] as const

type Content = Collection | SingleFile
export interface Call {
  args: ParsedArgs
  ctx: CommandContext
  site: OpenContent
  config: SiteConfig
}

export const refused = (reason: ErrorReason, message: string, suggestion?: string) =>
  new CliError(EXIT.usage, message, undefined, { reason, ...(suggestion ? { suggestion } : {}) })
export const isObject = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
/** as it is printed, which adds the last line's end */
const printed = (text: string) => text.replace(/\n$/, '')

const WORDS: Record<Problem['reason'], string> = {
  required: 'is required',
  type: 'has another type of value',
  pattern: 'does not have the right form:',
  short: 'has fewer characters than',
  long: 'has more characters than',
  few: 'has fewer items than',
  many: 'has more items than',
  low: 'is less than',
  high: 'is more than',
  choice: 'is none of the choices',
}
export const problemText = (problems: Problem[]) =>
  problems
    .map(({ at, reason, detail = '' }) => `${at} ${WORDS[reason]} ${detail}`.replace(/:? $/, ''))
    .join('; ')

/** the JSON of --values */
export function valuesIn({ args, ctx }: Pick<Call, 'args' | 'ctx'>): unknown {
  const { text, source } = readOpsInput(args, ctx, 'values')
  try {
    return JSON.parse(text)
  } catch (error) {
    throw refused('invalid_json', `${source}: not valid JSON (${(error as Error).message})`)
  }
}

export function collectionNamed({ config }: Call, name: string): Collection {
  const collections = contentsOf(config.items).filter((each) => each.type === 'collection')
  const found = collections.find((each) => each.name === name)
  if (found) return found
  throw refused(
    'target_not_found',
    `there is no collection ${name}`,
    `use one of: ${collections.map((each) => each.name).join(', ')}`,
  )
}

/** what describes the file at `path`, whether it is there or not */
function contentAt({ config }: Call, path: string): Content {
  const plain = !path.split('/').some((part) => /^\.{0,2}$/.test(part))
  const found = contentsOf(config.items)
    .filter((each) =>
      each.type === 'file'
        ? localeOf(path, each).path === each.path
        : entriesIn(each, [path]).length > 0,
    )
    // a folder in a folder has its own description
    .sort((a, b) => b.path.length - a.path.length)[0]
  if (plain && found) return found
  throw refused(
    'target_not_found',
    `.pages.yml describes no content at ${path}`,
    'see `content list <owner/name>` for what there is',
  )
}

async function list(call: Call): Promise<CommandResult> {
  const { args, ctx, site, config } = call
  const { repository, branch } = site
  const name = flagString(args, 'collection')
  if (name === undefined) {
    if (flagString(args, 'search') !== undefined)
      throw refused(
        'missing_argument',
        '--search looks through one collection',
        'name it with --collection; without --search the collections are listed',
      )
    const content = contentsOf(config.items).map((each) => ({
      name: each.name,
      label: each.label,
      type: each.type,
      path: each.path,
      fields: each.fields.map((field) => field.name),
      ...(each.type === 'collection' ? { entries: entriesIn(each, site.paths()).length } : {}),
    }))
    return {
      summary: content
        .map((each) => `${each.name}  ${each.path}${'entries' in each ? `  ${each.entries}` : ''}`)
        .join('\n'),
      detail: { repository, branch, content },
      summaryOnly: true,
    }
  }
  const collection = collectionNamed(call, name)
  const entries = entriesIn(collection, site.paths())
  await site.load(entries.map((entry) => listedFile(collection, entry)))
  if (entries.length > MAX_TEXTS)
    ctx.warn({
      code: 'truncated',
      message: `only ${MAX_TEXTS} files were read; further entries go by their files' names`,
    })
  const { by, descending } = collection.view
  const rows = sortRows(
    searchRows(
      rowsOf(collection, entries, site.textAt),
      flagString(args, 'search') ?? '',
      collection,
    ),
    collection,
    by,
    descending,
  )
  return {
    summary: rows.map(({ path, title }) => `${path}  ${title}`).join('\n') || 'no entries',
    detail: {
      repository,
      branch,
      entries: rows.map(({ path, title, locales, values }) => ({
        path,
        title,
        ...(Object.keys(locales).length ? { locales } : {}),
        values: Object.fromEntries(
          columnsOf(collection).map((column) => [column, shownValue(values, column, collection)]),
        ),
      })),
    },
    summaryOnly: true,
  }
}

async function read(call: Call): Promise<CommandResult> {
  const { args, site } = call
  const path = args.positionals[2]
  if (!path) throw refused('missing_argument', 'missing <path> argument')
  const content = contentAt(call, path)
  const found = await site.read(path)
  if (!found) throw refused('target_not_found', `there is no file ${path}`)
  const { text, sha } = found
  return {
    summary: printed(text),
    detail: {
      path,
      sha,
      content: content.name,
      text,
      ...(content.format === 'other' ? {} : { values: readEntry(text, content) }),
    },
    summaryOnly: true,
  }
}

/** what `withGiven` inside `work` does not take is refused in the words of the command line */
export function changing<T>(work: () => T): T {
  try {
    return work()
  } catch (error) {
    if (!(error instanceof NotChangeable)) throw error
    const { at, known } = error
    throw known
      ? refused('unknown_field', `there is no field ${at}`, `use: ${known.join(', ')}`)
      : refused(
          'unsupported',
          `the field ${at} cannot be changed here`,
          'leave it out; in an item of a list give it as `content read --json` shows it',
        )
  }
}

async function write(call: Call): Promise<CommandResult> {
  const { args, site } = call
  const asked = args.positionals[2]
  const named = flagString(args, 'collection')
  if (!asked && named === undefined)
    throw refused(
      'missing_argument',
      'missing <path> argument',
      'or name the --collection of a new entry',
    )
  const content = asked ? contentAt(call, asked) : collectionNamed(call, named!)
  if (content.format === 'other')
    throw refused('unsupported', `files of ${content.name} are in a format that is not written`)
  const given = valuesIn(call)

  const { text, sha } = (asked && (await site.read(asked))) || {}
  const base = flagString(args, 'base')
  if (base !== undefined && base !== sha) throw changed(asked ?? 'the entry')
  const isNew = text === undefined
  if (isNew && content.type === 'collection' && !content.may.create)
    throw refused('unsupported', `${content.name} takes no new entries`)
  const article = asked && isNew && content.type === 'collection'
  const free = article ? unhidden(asked, content, site.paths()) : asked
  if (free !== asked)
    throw refused(
      'invalid_argument',
      `Hugo would take ${asked} for the whole folder or a page of its list`,
      `use ${free}`,
    )

  const now = localNow()
  const was = isNew ? undefined : readEntry(text, content)
  let values: unknown = given
  let problems: Problem[]
  if (content.type === 'file' && content.list) {
    if (!Array.isArray(given)) throw usage('--values is not a list, as the file is')
    const before: unknown[] = Array.isArray(was) ? was : []
    changing(() => withGiven(given, before, content))
    problems = given.flatMap((item, i) =>
      problemsIn(content.fields, item, before[i], content.locales).map((each) => ({
        ...each,
        at: `[${i}].${each.at}`,
      })),
    )
  } else {
    if (!isObject(given)) throw usage('--values is not a JSON object')
    const old = was as Data | undefined
    const all = changing(() => withGiven(given, old ?? newValues(content.fields, now), content))
    problems = problemsIn(content.fields, all, old, content.locales)
    values = withoutEmpty(all, old, content.fields)
  }
  if (problems.length) throw usage(problemText(problems))

  const path = asked ?? newEntryPath(content as Collection, values, now, site.paths(), undefined)
  const written = writeEntry(text ?? '', values, content)
  if (flagBool(args, 'dry-run'))
    return {
      summary: printed(written),
      detail: { path, text: written, dryRun: true },
      summaryOnly: true,
    }
  const unchanged = !isNew && written === text
  if (!unchanged)
    await site.save(
      [{ path, base: sha, content: written }],
      flagString(args, 'message') ?? `${isNew ? 'Add' : 'Update'} ${path}`,
    )
  return {
    summary: unchanged ? `${path}: nothing had changed` : `${path}: committed to ${site.branch}`,
    detail: { repository: site.repository, branch: site.branch, path, sha: site.shaOf(path) },
    summaryOnly: true,
  }
}

const changed = (path: string) =>
  new CliError(EXIT.file, `${path} is not as it was read; nothing was committed`, undefined, {
    reason: 'stale',
    suggestion: 'read it again and repeat the change',
  })

/** a `.pages.yml` for a repository that has none (docs/spec/site-content.md, 11) */
async function init({ args, site }: Pick<Call, 'args' | 'site'>): Promise<CommandResult> {
  const { repository, branch } = site
  if (site.shaOf(CONFIG_FILE))
    throw new CliError(
      EXIT.file,
      `${repository} has a ${CONFIG_FILE} already; it is never written over`,
      undefined,
      {
        reason: 'output_exists',
        suggestion: 'see `content list <owner/name>` for what it describes',
      },
    )
  const { configText, findContent } = await import('@gladoffice/site-content/detect')
  const proposal = await findContent(site)
  const { found, skipped, media } = proposal
  if (!found.length)
    throw refused(
      'target_not_found',
      `${repository} has no articles that could be found`,
      'they are looked for in folders with two or more Markdown files that have front matter',
    )
  const asked = flagString(args, 'collection')?.split(',')
  const unknown = asked?.find((name) => !found.some((each) => each.name === name))
  if (unknown !== undefined)
    throw refused(
      'target_not_found',
      `nothing called ${unknown} was found`,
      `use one of: ${found.map(({ name }) => name).join(', ')}`,
    )
  const taken = found.map((each) => ({
    ...each,
    chosen: asked ? asked.includes(each.name) : each.chosen,
  }))
  const chosen = taken.filter((each) => each.chosen)
  if (!chosen.length)
    throw refused(
      'missing_argument',
      'only files of data were found',
      `name what is wanted: --collection ${found.map(({ name }) => name).join(',')}`,
    )
  const text = configText(
    proposal,
    chosen.map(({ name }) => ({ name })),
  )
  const dryRun = flagBool(args, 'dry-run')
  if (!dryRun)
    await site.save(
      [{ path: CONFIG_FILE, content: text }],
      flagString(args, 'message') ?? `Add ${CONFIG_FILE}`,
    )
  const rows = taken.map(
    ({ chosen, name, path, count }) => `${chosen ? '+' : '-'} ${name}  ${path}  ${count}`,
  )
  const without = skipped.map(
    ({ path, count, reason }) =>
      `! ${path}  ${count}  ${reason === 'format' ? 'no format that is edited here' : 'front matter that cannot be read'}`,
  )
  return {
    summary: dryRun
      ? printed(text)
      : [...rows, ...without, `${CONFIG_FILE}: committed to ${branch}`].join('\n'),
    detail: {
      repository,
      branch,
      path: CONFIG_FILE,
      text,
      found: taken.map(({ item: _, ...each }) => each),
      skipped,
      ...(media ? { media } : {}),
      ...(dryRun ? { dryRun } : {}),
    },
    summaryOnly: true,
  }
}

const ACTIONS: Record<string, (call: Call) => Promise<CommandResult>> = {
  list,
  read,
  write,
  add: async (call) => (await import('./content-add')).add(call),
}

export const run: CommandDef['run'] = async (args, ctx) => {
  const [action = '', given] = args.positionals
  const act = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined
  if (!act && action !== 'init')
    throw usage('say what to do', { suggestion: 'use content list, read, write, add or init' })
  if (!given) throw refused('missing_argument', 'missing <owner/name> argument')
  const repository = repositoryIn(given)
  const branch = flagString(args, 'branch')
  if (!isRepository(repository))
    throw usage(`${given} is not a repository`, { suggestion: 'write it as owner/name' })
  if (branch !== undefined && !isBranchName(branch))
    throw usage(`--branch ${branch} is not a branch name`)
  const access = await githubAccess(ctx.env)
  const { token, fetch } = access
  try {
    const site = await openContent({ repository, branch, token, fetch })
    if (!act) return await init({ args, site })
    const config = await site.config()
    if (!config)
      throw refused(
        'target_not_found',
        `${repository} has no .pages.yml, which says what its content is`,
        'write one from its folders: `content init <owner/name>`',
      )
    for (const { at, reason } of config.problems)
      ctx.warn({
        code: 'invalid_config',
        message: `.pages.yml: ${at} could not be read (${reason}) and is left out`,
      })
    return await act({ args, ctx, site, config })
  } catch (error) {
    if (error instanceof ContentConflict) throw changed(error.path)
    if (error instanceof DataError)
      throw new CliError(EXIT.file, error.message, undefined, { reason: 'invalid_file' })
    const said = await access.ended(error)
    throw said instanceof PublishError
      ? githubRefusal(said, { repository, branch, permission: 'Contents, Read and write,', access })
      : said
  }
}
