// SPDX-License-Identifier: Apache-2.0
// `content add` (docs/spec/site-content.md, 12): files as new articles, all in one commit.
import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { contentsOf, type Collection } from '@gladoffice/site-content/config'
import { localNow, type Data } from '@gladoffice/site-content/entry'
import { primaryField, shownValue } from '@gladoffice/site-content/files'
import { withGiven } from '@gladoffice/site-content/given'
import {
  articleFrom,
  articlePath,
  articleText,
  type Left,
  type Source,
} from '@gladoffice/site-content/import'
import { takesFiles } from '@gladoffice/site-content/places'
import { wordFacts } from '@gladoffice/site-content/word'
import { flagBool, flagString } from '../args'
import { ensureDom } from '../dom'
import { readDataText } from '../exports/data'
import { docsInput } from '../formats/gladdoc'
import { htmlToMarkdown, localPicture, textLanguage } from '../formats/markdown'
import { wordMarkdown } from '../formats/word-markdown'
import { extension, resolveInput } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import {
  changing,
  collectionNamed,
  isObject,
  problemText,
  refused,
  valuesIn,
  type Call,
} from './content-run'

const WORD = ['docx', 'docm', 'dotx', 'dotm', 'gladdoc']
const TYPES = [...WORD, 'md', 'markdown', 'html', 'htm']

const NAMES: Record<Left['what'], string> = {
  comments: 'comments',
  headers: 'page headers and footers',
  hidden: 'hidden text',
  colors: 'text colors',
  columns: 'columns',
  boxes: 'text boxes (their text stays)',
  changes: 'tracked changes (the text is as if they were accepted)',
  formulas: 'formulas (they stay as LaTeX)',
  pictures: 'pictures',
  details: 'front matter',
}
const leftText = (left: Left[]) =>
  left.map(({ what, names }) => NAMES[what] + (names ? `: ${names.join(', ')}` : '')).join('; ')

async function sourceOf(path: string, ctx: CommandContext): Promise<Source> {
  const type = extension(path)
  if (!TYPES.includes(type))
    throw refused(
      'unsupported',
      `no article is made from .${type} files`,
      `use: ${TYPES.join(', ')}`,
    )
  const file = resolveInput(path, ctx, WORD.includes(type) ? 'docx' : undefined)
  const name = basename(file)
  const beside = async (src: string) => {
    const picture = localPicture(src, { file, ctx })
    return picture ? new Uint8Array(readFileSync(picture)) : undefined
  }
  if (!WORD.includes(type)) {
    const text = readDataText(file)
    if (!type.startsWith('htm')) return { name, text, beside, language: textLanguage(text) }
    await ensureDom()
    const page = new DOMParser().parseFromString(text, 'text/html')
    const title = page.title.trim()
    const words = page.body.textContent ?? ''
    return {
      name,
      text: await htmlToMarkdown(page.body.innerHTML),
      info: title ? { title } : {},
      beside,
      language: page.documentElement.lang || textLanguage(words),
    }
  }
  const { docx } = await docsInput(file)
  const { markdown, detail } = await wordMarkdown(
    docx,
    // hidden text is named with the rest
    (warning) =>
      warning.code !== 'formatting_dropped' &&
      ctx.warn({ ...warning, message: `${name}: ${warning.message}` }),
    { images: true },
  )
  const { images } = detail.skipped
  return {
    name,
    text: markdown,
    ...wordFacts(docx),
    ...(images ? { lost: [`${images} that could not be read`] } : {}),
    language: textLanguage(markdown.replace(/data:image\/[^)]*/g, '')),
  }
}

/** the collection that is named, or the only one that takes files */
function target(call: Call): Collection {
  const name = flagString(call.args, 'collection')
  const all = contentsOf(call.config.items).filter(takesFiles)
  const names = all.map((each) => each.name).join(', ')
  if (name === undefined) {
    if (all.length === 1) return all[0]!
    throw all.length
      ? refused('missing_argument', 'several collections take articles', `--collection: ${names}`)
      : refused('unsupported', 'no collection takes new entries with a text')
  }
  const found = collectionNamed(call, name)
  if (takesFiles(found)) return found
  throw refused(
    'unsupported',
    `${name} takes no new entries with a text`,
    names ? `use one of: ${names}` : undefined,
  )
}

export async function add(call: Call): Promise<CommandResult> {
  const { args, ctx, site, config } = call
  const files = args.positionals.slice(2)
  if (!files.length) throw refused('missing_argument', 'missing <files…> argument')
  const collection = target(call)
  const primary = primaryField(collection)
  const given = flagString(args, 'values') === undefined ? {} : valuesIn(call)
  if (!isObject(given)) throw refused('invalid_argument', '--values is not a JSON object')
  // what fits no file is said before the first one is read
  changing(() => withGiven(given, {}, collection))
  const now = localNow()
  const paths = site.paths()
  const beside: string[] = []
  const changes: { path: string; base?: string; content: string | Uint8Array }[] = []
  const added: (Data & { path: string; title: string; left: Left[] })[] = []
  const skipped: { file: string; reason: string }[] = []

  for (const file of files) {
    try {
      const source = await sourceOf(file, ctx)
      const made = await articleFrom(source, collection, config, {
        taken: [...paths, ...beside],
        now,
      })
      const { path: free, there } = articlePath(
        collection,
        changing(() => withGiven(given, made.values, collection)),
        now,
        paths,
        { language: made.language, beside },
      )
      const before = flagBool(args, 'replace') && there ? await site.read(there) : undefined
      const {
        problems,
        text,
        values,
        files: shown,
      } = changing(() =>
        articleText(collection, made.values, {
          draft: !flagBool(args, 'publish'),
          old: before?.text,
          given,
          start: made.start,
          files: made.files,
          media: config.media,
        }),
      )
      if (problems.length) throw refused('invalid_argument', problemText(problems))
      const path = before ? there! : free
      const pictures = shown.map((each) => each.path)
      changes.push(...shown, { path, base: before?.sha, content: text })
      beside.push(path, ...pictures)
      added.push({
        file,
        path,
        title: String(
          (primary && shownValue(values, primary, collection)) ?? basename(file, extname(file)),
        ),
        left: made.left,
        pictures,
        ...(before ? { replaced: true } : {}),
        ...(flagBool(args, 'dry-run') ? { text } : {}),
      })
    } catch (error) {
      if (files.length === 1) throw error
      skipped.push({ file, reason: (error as Error).message })
    }
  }

  if (!added.length)
    throw new CliError(
      EXIT.file,
      `nothing was added: ${skipped.map(({ file, reason }) => `${file}: ${reason}`).join('; ')}`,
      { skipped },
      { reason: 'invalid_file' },
    )
  const dryRun = flagBool(args, 'dry-run')
  if (!dryRun)
    await site.save(
      changes,
      flagString(args, 'message') ??
        `Add ${added.length === 1 ? added[0]!.path : `${added.length} entries to ${collection.name}`}`,
    )
  return {
    summary: [
      ...added.map(
        ({ path, title, left }) =>
          `${path}  ${title}${left.length ? `  (left out: ${leftText(left)})` : ''}`,
      ),
      ...skipped.map(({ file, reason }) => `! ${file}  ${reason}`),
      dryRun ? 'nothing was committed' : `committed to ${site.branch}`,
    ].join('\n'),
    detail: {
      repository: site.repository,
      branch: site.branch,
      collection: collection.name,
      added,
      skipped,
      ...(dryRun ? { dryRun } : {}),
    },
    summaryOnly: true,
  }
}
