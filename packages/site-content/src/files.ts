// SPDX-License-Identifier: Apache-2.0
// Which files are entries, what a new one is called, and where a language and a picture of it lie
// (docs/spec/site-content.md, 5).
import { articleFile } from '@gladoffice/platform/github-place'
import type { Collection, Field, Locales, Media } from './config'
import { isData, valueAt } from './data'
import { projectAt } from './project'

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
/** `about.md` as `about` and `.md`; a name that begins with a dot is all name */
const split = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? ([name.slice(0, dot), name.slice(dot)] as const) : ([name, ''] as const)
}

type Placed = Pick<Collection, 'path'> & { locales?: Locales }

/** Where the file of the default language has its translation. */
export function pathInLocale(path: string, code: string, { path: root, locales }: Placed): string {
  const place = locales?.place
  if (!place || (code === locales.default && place.omit)) return path
  const [folder, [stem, extension]] = [folderOf(path), split(nameOf(path))]
  const { at, separator } = place
  if (at === 'suffix') return `${folder}${stem}${separator}${code}${extension}`
  if (at === 'prefix') return `${folder}${code}${separator}${stem}${extension}`
  if (at === 'root') return `${code}/${path}`
  if (at === 'parent') return `${folder}${code}/${stem}${extension}`
  const before = at === 'custom' ? (place.after ?? '') : root
  const start = before && path.startsWith(`${before}/`) ? before.length + 1 : 0
  return `${path.slice(0, start)}${code}/${path.slice(start)}`
}

/** the language of a file, and its path without the language's mark */
export function localeOf(path: string, content: Placed): { path: string; code?: string } {
  const { locales } = content
  if (!locales?.place) return { path }
  const { at, separator, after = '', omit } = locales.place
  for (const { code } of locales.codes) {
    let bare: string | undefined
    const [folder, [stem, extension]] = [folderOf(path), split(nameOf(path))]
    if (at === 'suffix' && stem.endsWith(separator + code))
      bare = folder + stem.slice(0, -(separator + code).length) + extension
    else if (at === 'prefix' && stem.startsWith(code + separator))
      bare = folder + stem.slice((code + separator).length) + extension
    else if (at === 'parent' && `/${folder}`.endsWith(`/${code}/`))
      bare = folder.slice(0, -code.length - 1) + stem + extension
    else if (at === 'root' || at === 'collection' || at === 'custom') {
      const before = at === 'root' ? '' : at === 'custom' ? after : content.path
      const start = before ? `${before}/${code}/` : `${code}/`
      if (path.startsWith(start)) bare = (before && `${before}/`) + path.slice(start.length)
    }
    if (bare !== undefined && pathInLocale(bare, code, content) === path)
      return { path: bare, code }
  }
  return omit ? { path, code: locales.default } : { path }
}

export interface EntryFile {
  /** the file of the default language, or the only one */
  path: string
  /** the file of each language that has one */
  locales: Record<string, string>
}

/** The entries of a collection among all `paths` of the repository. */
export function entriesIn(
  collection: Placed & Pick<Collection, 'exclude' | 'filename' | 'subfolders'>,
  paths: Iterable<string>,
): EntryFile[] {
  const [, extension] = split(nameOf(collection.filename.template))
  const root = collection.path && `${collection.path}/`
  const found = new Map<string, EntryFile>()
  for (const file of paths) {
    if (!file.endsWith(extension)) continue
    const { path, code } = localeOf(file, collection)
    if (collection.locales?.place && !code) continue
    const below = path.slice(root.length)
    if (!path.startsWith(root) || collection.exclude.includes(nameOf(path))) continue
    if (/(?:^|\/)\./.test(below) || (!collection.subfolders && below.includes('/'))) continue
    const entry = found.get(path) ?? { path, locales: {} }
    found.set(path, entry)
    if (code) entry.locales[code] = file
  }
  return [...found.values()]
}

/** a text as a part of an address; letters of every script stay */
export const slugOf = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    // with a date and an ending below the 255 bytes a file system takes, also in Chinese
    .slice(0, 60)
    .replace(/-+$/, '')

/** the field an entry is called by */
export function primaryField({
  view,
  fields,
}: Pick<Collection, 'view' | 'fields'>): string | undefined {
  if (view.primary) return view.primary
  const texts = fields.filter(
    ({ type, list }) => !list && ['string', 'text', 'number', 'date'].includes(type),
  )
  const named = ['title', 'name', 'label'].map((name) => texts.find((each) => each.name === name))
  return (named.find(Boolean) ?? texts[0])?.name
}

/** a value, or of one with several languages the default one's */
export function shownValue(
  values: unknown,
  path: string,
  { fields, locales }: { fields: Field[]; locales?: Locales },
) {
  const value = valueAt(values, path)
  const field = fields.find(({ name }) => name === path)
  return field?.localized && locales?.scheme === 'fields' ? valueAt(value, locales.default) : value
}

/**
 * `stem-2.md` when `stem.md` is there already, in any language of `content`: what is free in one alone would
 * become a translation of the other entry. Both paths are without a language's mark. Upper and lower case are
 * one name on many disks. A name the website would take for another language's (`make-it.md`, Italian) is not free.
 */
export function free(path: string, taken: Iterable<string>, content?: Placed): string {
  const names = new Set([...taken].map((each) => each.toLowerCase()))
  const { codes = [], place, default: main } = content?.locales ?? {}
  const isTaken = (each: string) =>
    [each, ...codes.map(({ code }) => pathInLocale(each, code, content!))].some((one) =>
      names.has(one.toLowerCase()),
    )
  // a folder is no part of the name: no number would change it
  const isMarked = (each: string) =>
    !!place?.omit && /fix$/.test(place.at) && localeOf(each, content!).code !== main
  const [stem, extension] = split(nameOf(path))
  const first = place?.at === 'prefix' && isMarked(path)
  let made = path
  for (let i = 2; isTaken(made) || isMarked(made); i++)
    made = folderOf(path) + (first ? `${i}-${stem}` : `${stem}-${i}`) + extension
  return made
}

/** The file of a new entry of the default language; `now` is `yyyy-MM-ddTHH:mm:ss`. */
export function newEntryPath(
  collection: Collection,
  values: unknown,
  now: string,
  taken: Iterable<string>,
  /** a name the person wrote */
  name?: string,
): string {
  const { locales } = collection
  const own = free(entryName(collection, values, now, taken, name), taken, collection)
  return locales ? pathInLocale(own, locales.default, collection) : own
}

/** what a new entry is called before its language's mark, whether the name is free or not */
export function entryName(
  collection: Collection,
  values: unknown,
  now: string,
  taken: Iterable<string>,
  name?: string,
): string {
  const [year, month, day, hour, minute, second] = now.split(/[-T:]/)
  const times: Record<string, string | undefined> = { year, month, day, hour, minute, second }
  const primary = primaryField(collection)
  const valueOf = (path: string) => slugOf(String(shownValue(values, path, collection) ?? ''))
  const { template } = collection.filename
  const [, extension] = split(nameOf(template))
  const made = template
    .replace(/^\//, '')
    .replace(/\{(?:fields\.)?([^}]+)\}/g, (token, path: string) =>
      token === '{primary}' || token === '{slug}'
        ? (primary && valueOf(primary)) || 'untitled'
        : (times[path] ?? valueOf(path)),
    )
  const parts = (
    name ? [...made.split('/').slice(0, -1), `${slugOf(name)}${extension}`] : made.split('/')
  )
    .filter((part) => part && !/^\.+$/.test(part))
    .map((part) => (part === extension ? `untitled${extension}` : part))
  const framework = projectAt(taken, collection.path)?.framework
  // a template that says `index.md` itself means it
  if (nameOf(template) !== `index${extension}`)
    parts.push(articleFile(framework, parts.pop() ?? `untitled${extension}`))
  const file = (collection.subfolders ? parts : parts.slice(-1)).join('/')
  return [collection.path, file].filter(Boolean).join('/')
}

/**
 * `path` of a new article, under another name where it would hide the articles beside it
 * (`articleFile`); an `index.md` in a folder of its own hides none.
 */
export function unhidden(
  path: string,
  { path: root }: Pick<Collection, 'path'>,
  paths: string[],
): string {
  const folder = folderOf(path)
  const beside = (each: string) =>
    folderOf(each) === folder && /^(?!index\.).*\.(?:md|markdown)$/.test(nameOf(each))
  if (folder !== `${root}/` && !paths.some(beside)) return path
  return folder + articleFile(projectAt(paths, root)?.framework, nameOf(path))
}

/** What is written into an entry for a file of a library; none for a file outside of it. */
export function mediaAddress(path: string, { input, output }: Media): string | undefined {
  const root = input && `${input}/`
  if (!path.startsWith(root)) return undefined
  return `${output}/${path.slice(root.length)}`
}

/** an address as a whole in a text, not as the start or the end of another file's */
function mentionOf(address: string): RegExp {
  const own = [address, encodeURI(address)].map((each) =>
    each.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&'),
  )
  const before = String.raw`(?:(?<=://[^\s/]+)|(?<![\p{L}\p{N}_%~-]))`
  const after = String.raw`(?![.-]*[\p{L}\p{N}_%~+@$/])`
  return new RegExp(`${before}(?:${own.join('|')})${after}`, 'gu')
}

/** those of `files` that a text shows, by their addresses in the libraries */
export const shownIn = <T extends { path: string }>(
  text: string,
  files: T[],
  media: Media[],
): T[] =>
  files.filter(({ path }) =>
    media.some((each) => {
      const address = mediaAddress(path, each)
      return address && mentionOf(address).test(text)
    }),
  )

/**
 * Pictures right before they are saved: one whose path is `taken` by now gets another, and `renamed` gives what
 * was written of it (values, a text) the new address.
 */
export function freed<T extends { path: string }>(
  files: T[],
  taken: string[],
  media: Media[],
): { files: T[]; renamed: <V>(value: V) => V } {
  const names = new Set(taken.map((each) => each.toLowerCase()))
  const own = files.map(({ path }) => path)
  const moves: ((text: string) => string)[] = []
  const made = files.map((file) => {
    if (!names.has(file.path.toLowerCase())) return file
    const path = free(file.path, [...taken, ...own])
    own.push(path)
    for (const each of media) {
      const [was, now] = [mediaAddress(file.path, each), mediaAddress(path, each)]
      if (was && now)
        moves.push((text) =>
          text.replace(mentionOf(was), (found) => (found === was ? now : encodeURI(now))),
        )
    }
    return { ...file, path }
  })
  const renamed = (value: unknown): unknown =>
    typeof value === 'string'
      ? moves.reduce((text, move) => move(text), value)
      : Array.isArray(value)
        ? value.map(renamed)
        : isData(value)
          ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, renamed(each)]))
          : value
  return { files: made, renamed: <V>(value: V) => (moves.length ? (renamed(value) as V) : value) }
}

/** The file in the repository of an address an entry has; none for one elsewhere. */
export function mediaPath(address: string, media: Media[]): string | undefined {
  for (const { input, output } of [...media].sort((a, b) => b.output.length - a.output.length)) {
    if (!address.startsWith(`${output}/`)) continue
    let rest = address.slice(output.length + 1).replace(/[?#].*$/, '')
    try {
      rest = decodeURI(rest)
    } catch {
      // a name with a percent sign of its own
    }
    if (rest && !rest.split('/').some((part) => /^\.{1,2}$/.test(part)))
      return (input && `${input}/`) + rest
  }
  return undefined
}

/** The file of a new picture in its library, or why it cannot go there. */
export function newMediaPath(
  file: { name: string; size: number },
  media: Media,
  taken: Iterable<string>,
): string | { refused: 'type' | 'size' } {
  const [stem, dotted] = split(file.name.replace(/^.*[\\/]/, ''))
  const extension = dotted.toLowerCase()
  if (media.extensions && !media.extensions.includes(extension.slice(1))) return { refused: 'type' }
  if (media.maxBytes !== undefined && file.size > media.maxBytes) return { refused: 'size' }
  // a name is part of an address: signs an address gives a meaning to never stay
  const kept =
    media.rename === 'random'
      ? crypto.randomUUID()
      : media.rename === 'safe'
        ? slugOf(stem)
        : stem.replace(/[\s%?#"'<>()[\]{}|^`]+/g, '-')
  return free(`${media.input && `${media.input}/`}${kept || 'file'}${extension}`, taken)
}
