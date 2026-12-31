// SPDX-License-Identifier: Apache-2.0
// A .pages.yml for a website that has none, from its folders and a few of its files
// (docs/spec/site-content.md, 11). Its keys are those of https://pagescms.org/docs/configuration/.
import { Document } from 'yaml'
import { contentsOf, readConfig, type Collection } from './config'
import { isData, type Data } from './data'
import { bodyField, fieldsOf, isPicture, labelOf, most, type Library } from './detect-fields'
import { BODY, readEntry } from './entry'
import { entriesIn } from './files'
import type { OpenContent } from './repository'

const MOST_SAMPLES = 40
const MOST_COLLECTIONS = 12
const MOST_DATA = 10
const SAMPLES = 8

/** what one collection or file of the proposal is */
export interface Found {
  /** its `name` in the file */
  name: string
  label: string
  type: 'collection' | 'file'
  path: string
  /** how many files */
  count: number
  fields: { name: string; type: string; list: boolean }[]
  /** keys the samples have that are not described: they stay as they are */
  left: string[]
  /** whether it is ticked before the person chooses */
  chosen: boolean
  /** as `.pages.yml` has it */
  item: Data
}
export interface Proposal {
  found: Found[]
  /** what may be articles and cannot be edited here */
  skipped: { path: string; count: number; reason: 'format' | 'unreadable' }[]
  media?: Library
}

const NO_FOLDER =
  /^(?:\..*|node_modules|bower_components|vendor|themes?|public|static|assets|dist|build|out|target|coverage|lib|_site|tests?|test[_-].*|__tests__|spec|fixtures|features|archetypes|layouts|_(?:includes|layouts|sass|plugins))$/i
const NO_ARTICLE =
  /^(?:readme|licen[cs]e|changelog|contributing|code[-_]of[-_]conduct|security|support|agents|claude|todo|_index)(?:\..*)?$/i
const ARTICLE = /\.(?:mdx?|markdown)$/i
const DATA = /\.(?:ya?ml|json)$/i
const OTHER = /\.(?:adoc|asciidoc|org|rst|rmd|ipynb)$/i
const BLOG = /^_?(?:posts?|blog|articles?|news|writings?|journal|essays?|notes?)$/i
const LANGUAGE = /^[a-z]{2}(?:-[a-z]{2,4})?$/i
const ASTRO = /^src\/(?:content\.config|content\/config)\.(?:[mc]?[jt]s)$/

/** an address that begins with a folder of the library */
const BARE = '.'

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const extensionOf = (path: string) => path.slice(path.lastIndexOf('.') + 1)
const isOpen = (path: string) =>
  !folderOf(path)
    .split('/')
    .some((part) => NO_FOLDER.test(part))
const half = (all: unknown[], some: unknown[]) => some.length * 2 > all.length

interface Group {
  root: string
  extension: string
  files: string[]
}

/** The folders of a repository that may hold articles, those that sound like a blog first. */
function groupsIn(
  paths: string[],
  bases: string[],
): { groups: Group[]; others: Map<string, number> } {
  const open = paths.filter(isOpen)
  const inPosts = (path: string) =>
    /(?:^|\/)_(?:posts|drafts)\//.test(path) && /\.html$/i.test(path)
  const articles = open.filter(
    (path) => (ARTICLE.test(path) || inPosts(path)) && !NO_ARTICLE.test(nameOf(path)),
  )
  /** how many articles each folder has itself, and how many folders with an index.md */
  const direct = new Map<string, number>()
  const bundles = new Map<string, number>()
  const count = (of: Map<string, number>, folder: string) =>
    void of.set(folder, (of.get(folder) ?? 0) + 1)
  for (const path of articles) {
    count(direct, folderOf(path))
    if (/^index\./i.test(nameOf(path))) count(bundles, folderOf(folderOf(path)))
  }

  /** where the site builders have articles; none for any other folder */
  function known(path: string): string | undefined {
    const folder = folderOf(path)
    const parts = folder.split('/')
    const base = bases.find((each) => `${folder}/`.startsWith(`${each}/`))
    if (base) return base
    for (const [i, part] of parts.entries()) {
      if (/^_[a-z]/i.test(part) && part !== '_data') return parts.slice(0, i + 1).join('/')
      const pages = part === 'pages' && (!i || parts[i - 1] === 'src')
      if (!pages && !/^(?:content|_?data)$/.test(part)) continue
      const section = parts.slice(0, i + 2).join('/')
      // one folder for each language, with the sections below
      const deeper = LANGUAGE.test(parts[i + 1] ?? '') && parts.length > i + 2
      return deeper && !direct.has(section) ? parts.slice(0, i + 3).join('/') : section
    }
    return undefined
  }
  /** the highest folder with several articles; years and months belong to the one above */
  function other(path: string): string | undefined {
    const parts = folderOf(path).split('/')
    for (let i = 1; i <= parts.length; i++) {
      const folder = parts.slice(0, i).join('/')
      if ((direct.get(folder) ?? 0) < 2 && (bundles.get(folder) ?? 0) < 2) continue
      while (i > 1 && /^(?:\d{4}|\d\d)$/.test(parts[i - 1]!)) i--
      return parts.slice(0, i).join('/')
    }
    return undefined
  }

  const groups = new Map<string, Group>()
  function put(path: string, root: string | undefined) {
    if (!root) return
    const extension = extensionOf(path)
    const key = `${root}\n${extension}`
    const group = groups.get(key) ?? { root, extension, files: [] }
    groups.set(key, group)
    group.files.push(path)
  }
  for (const path of articles) put(path, known(path) ?? other(path))
  for (const path of open.filter((each) => DATA.test(each))) {
    const root = known(path)
    if (root && /(?:^|\/)(?:content|_?data)\/[^/]+$/.test(root)) put(path, root)
  }
  const others = new Map<string, number>()
  for (const path of open.filter((each) => OTHER.test(each))) {
    const root = known(path)
    if (root) count(others, root)
  }

  const sounds = ({ root }: Group) =>
    root.split('/').some((part) => BLOG.test(part)) ? 2 : /_drafts$/.test(root) ? 0 : 1
  return {
    others,
    groups: [...groups.values()]
      // a folder that is one page, and data that is one file
      .filter(({ root, files, extension }) =>
        DATA.test(`.${extension}`)
          ? files.length > 1
          : files.some((path) => path !== `${root}/index.${extension}`),
      )
      .sort((a, b) => sounds(b) - sounds(a) || b.files.length - a.files.length)
      .slice(0, MOST_COLLECTIONS),
  }
}

/** `count` of `all`, from the first to the last */
const spread = <T>(all: T[], count: number): T[] =>
  all.length <= count
    ? all
    : Array.from(
        { length: count },
        (_, i) => all[Math.round((i * (all.length - 1)) / (count - 1))]!,
      )

/** how a new file is named: as most of the old ones are */
function filenameOf({ root, extension, files }: Group): string {
  const names = files.map((path) => path.slice(root.length + 1, -extension.length - 1).split('/'))
  const inFolder = half(
    names,
    names.filter((parts) => parts.length > 1 && parts.at(-1) === 'index'),
  )
  const own = names.map((parts) => (inFolder ? parts.slice(0, -1) : parts))
  const dated = half(
    own,
    own.filter((parts) => /^\d{4}-\d\d-\d\d-/.test(parts.at(-1) ?? '')),
  )
  const above = own.map((parts) => parts.slice(0, -1).join('/'))
  const folder = half(
    above,
    above.filter((each) => /^\d{4}$/.test(each)),
  )
    ? '/{year}/'
    : half(
          above,
          above.filter((each) => /^\d{4}\/\d\d$/.test(each)),
        )
      ? '/{year}/{month}/'
      : ''
  return `${folder}${dated ? '{year}-{month}-{day}-' : ''}{primary}${inFolder ? '/index' : ''}.${extension}`
}

interface Sample {
  path: string
  values: Data
}

function picturesOf(value: unknown): string[] {
  if (typeof value === 'string') return isPicture(value) && !/\s/.test(value) ? [value] : []
  return Array.isArray(value) || isData(value) ? Object.values(value).flatMap(picturesOf) : []
}

/** The library the articles take their pictures from: a folder, and how they write it. */
function mediaIn(samples: Sample[], paths: string[]): Library | undefined {
  const files = new Map<string, string[][]>()
  for (const path of paths.filter(isPicture))
    files.set(nameOf(path), [...(files.get(nameOf(path)) ?? []), path.split('/')])
  const uses: { roots: string; shared: string[] }[] = []
  for (const { path, values } of samples) {
    const { [BODY]: body = '', ...front } = values
    const inText = [
      ...String(body).matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)|<img[^>]*?\ssrc=["']([^"']+)/g),
    ].map(([, a, b]) => (a ?? b)!)
    for (const address of [...picturesOf(front), ...inText]) {
      const parts = address.replace(/[?#].*$/, '').split('/')
      if (parts.length < 2 || /^(?:[a-z]+:|\/\/)/i.test(address)) continue
      let best: { file: string[]; same: number } | undefined
      for (const file of files.get(parts.at(-1)!) ?? []) {
        let same = 0
        while (
          same < parts.length &&
          same < file.length &&
          parts.at(-1 - same) === file.at(-1 - same)
        )
          same++
        if (same > (best?.same ?? 0)) best = { file, same }
      }
      // a picture beside its article is in no library
      if (!best || (folderOf(path) && best.file.join('/').startsWith(`${folderOf(path)}/`)))
        continue
      const { file, same } = best
      if (parts[0] === '..') {
        const up = parts.filter((part) => part === '..').length
        const from = folderOf(path).split('/').slice(0, -up)
        if ([...from, ...parts.slice(up)].join('/') !== file.join('/')) continue
      }
      // another file of the same name says nothing
      else if (
        same < 2 &&
        !(address === `/${file.at(-1)}` && /^(?:public|static)?$/.test(file.slice(0, -1).join('/')))
      )
        continue
      const [input, output] = [file, parts].map((each) => each.slice(0, -same).join('/'))
      // `images/a.png` begins with the folder itself, `/images/a.png` does not
      const roots = `${input}\n${same === parts.length ? BARE : output}`
      uses.push({ roots, shared: file.slice(-same, -1) })
    }
  }
  const roots = most(uses.map((each) => each.roots))
  if (roots !== undefined) {
    const folders = uses.filter((each) => each.roots === roots).map(({ shared }) => shared)
    const first = most(folders.map(([each]) => each))
    const inside = folders.filter(([each]) => each === first)
    const folder: string[] = first === undefined ? [] : [first]
    // two pictures may lie in one article's own folder by chance
    for (let i = 1; inside.length > 2; i++) {
      const next = inside[0]![i]
      if (!next || /^\d+$/.test(next) || inside.some((each) => each[i] !== next)) break
      folder.push(next)
    }
    const [input = '', output = ''] = roots.split('\n')
    return {
      input: [input, ...folder].filter(Boolean).join('/'),
      output: [...(output === BARE ? [] : [output]), ...folder].join('/'),
    }
  }
  const usual =
    /^(?:(?:public|static)\/)?(?:images?|img|uploads?|media|assets|photos|pictures)(?=\/)/i
  // Hugo and Astro serve their static folder alone
  const served = paths.some((path) => /^(?:src\/)?content\//.test(path))
    ? paths.filter((path) => /^(?:public|static)\//.test(path))
    : paths
  const input = most(served.filter(isPicture).flatMap((path) => usual.exec(path)?.[0] ?? []))
  return input ? { input, output: `/${input.replace(/^(?:public|static)\//i, '')}` } : undefined
}

/** What the content list shows of a collection, and the newest first. */
function viewOf(fields: Data[]): Data | undefined {
  const named = (names: RegExp, types: string[]) =>
    fields.find(
      ({ name, type, list, hidden }) =>
        names.test(name as string) && types.includes(type as string) && !list && !hidden,
    )?.name as string | undefined
  const primary = ['title', 'name', 'label']
    .map((name) => named(new RegExp(`^${name}$`, 'i'), ['string', 'text']))
    .find(Boolean)
  const date = named(/^(?:pub|date|created|posted)/i, ['date']) ?? named(/./, ['date'])
  if (!primary && !date) return undefined
  const both = [primary, date].filter((name) => name !== undefined)
  return {
    fields: [...both, ...[named(/^draft$/i, ['boolean'])].filter(Boolean)],
    ...(primary ? { primary } : {}),
    sort: [...both].reverse(),
    ...(date ? { default: { sort: date, order: 'desc' } } : {}),
  }
}

type Source = Pick<OpenContent, 'paths' | 'load' | 'textAt'>

/** What a website without `.pages.yml` holds. It reads and writes nothing else. */
export async function findContent(content: Source): Promise<Proposal> {
  const paths = content.paths()
  const setup = paths.find((path) => ASTRO.test(path))
  if (setup) await content.load([setup])
  // read as text, never run
  const bases = [
    ...((setup && content.textAt(setup)) || '').matchAll(/\bbase:\s*(["'`])([^"'`$]+)\1/g),
  ]
    .map(([, , base]) => base!.replace(/^\.?\/|\/$/g, ''))
    .filter((base) => base && !base.startsWith('..'))
  const { groups, others } = groupsIn(paths, bases)
  const single = paths
    .filter((path) => /(?:^|\/)_?data\/[^/]+$/.test(path) && DATA.test(path) && isOpen(path))
    .slice(0, MOST_DATA)

  const left = MOST_SAMPLES - single.length - (setup ? 1 : 0)
  const each = Math.min(SAMPLES, Math.max(2, Math.floor(left / Math.max(1, groups.length))))
  const asked = groups.map(({ files }) => spread([...files].sort(), each))
  await content.load([...asked.flat(), ...single])

  const skipped: Proposal['skipped'] = [...others]
    .filter(([, count]) => count > 1)
    .map(([path, count]) => ({ path, count, reason: 'format' }))
  const read = groups.flatMap((group, i) => {
    const structured = DATA.test(`.${group.extension}`)
    const format = !structured ? 'front-matter' : group.extension === 'json' ? 'json' : 'yaml'
    const texts = asked[i]!.flatMap((path) => {
      const text = content.textAt(path)
      return text === undefined ? [] : [{ path, text }]
    })
    const samples = texts.flatMap(({ path, text }): Sample[] => {
      try {
        const values = readEntry(text, { format, fields: [] })
        return isData(values) ? [{ path, values }] : []
      } catch {
        return []
      }
    })
    const { root: path, files } = group
    if (!half(texts, samples)) {
      if (texts.length && !structured)
        skipped.push({ path, count: files.length, reason: 'unreadable' })
      return []
    }
    const described = samples.filter(({ values }) =>
      Object.keys(values).some((key) => key !== BODY),
    )
    if (described.length * 2 < samples.length) return []
    const toml = half(
      texts,
      texts.filter(({ text }) => /^\ufeff?\+\+\+/.test(text)),
    )
    return [{ ...group, structured, samples, toml }]
  })
  const media = mediaIn(
    read.flatMap(({ samples }) => samples),
    paths,
  )

  const names = new Set<string>()
  const labels = new Set<string>()
  /** a name and a label no other one has; `twin` is the ending when another one has the same folder */
  function called(path: string, twin?: string) {
    const parts = path.replace(/\.\w+$/, '').split('/')
    const last = parts.at(-1)!.replace(/^_/, '')
    const more = twin ?? parts.at(-2)?.replace(/^_/, '')
    const label = labelOf(last === 'content' ? 'pages' : last)
    const free = [label, ...(more ? [`${label} (${more})`] : [])]
    const own = free.find((each) => !labels.has(each)) ?? path
    labels.add(own)
    const base = last.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'content'
    let name = base
    for (let i = 2; names.has(name); i++) name = `${base}-${i}`
    names.add(name)
    return { name, label: own }
  }
  const shown = (fields: Data[]) =>
    fields.map(({ name, type, list }) => ({ name, type, list: !!list }) as Found['fields'][number])

  const found = read.map((group): Found => {
    const { root, extension, samples, structured, toml } = group
    const { fields, left } = fieldsOf(
      samples.map(({ values }) => values),
      { media, toml },
    )
    if (!structured)
      fields.push(
        bodyField(
          samples.map(({ values }) => String(values[BODY])),
          extension.toLowerCase(),
        ),
      )
    const twin = read.find((each) => each.root === root)!.extension !== extension
    const { name, label } = called(root, twin ? extension : undefined)
    const below = paths.filter(
      (path) => path.startsWith(`${root}/`) && path.endsWith(`.${extension}`),
    )
    const exclude = [...new Set(below.map(nameOf).filter((file) => NO_ARTICLE.test(file)))]
    const view = viewOf(fields)
    const template = filenameOf(group)
    const flat = read.some((each) => each.root.startsWith(`${root}/`))
    const item: Data = {
      name,
      label,
      type: 'collection',
      path: root,
      ...(toml ? { format: 'toml-frontmatter' } : {}),
      filename: view?.primary ? template : { template, field: 'create' },
      ...(flat ? { subfolders: false } : {}),
      ...(exclude.length ? { exclude } : {}),
      ...(view ? { view } : {}),
      fields,
    }
    // counted as the list will count them
    const [collection] = contentsOf(readConfig(configOf([item])).items) as [Collection]
    const count = entriesIn(collection, paths).length
    return {
      name,
      label,
      type: 'collection',
      path: root,
      count,
      fields: shown(fields),
      left,
      chosen: true,
      item,
    }
  })

  for (const path of single) {
    const text = content.textAt(path)
    if (text === undefined) continue
    let values: unknown
    try {
      values = readEntry(text, { format: /json$/i.test(path) ? 'json' : 'yaml', fields: [] })
    } catch {
      continue
    }
    const list = Array.isArray(values)
    const { fields, left } = fieldsOf([values].flat().filter(isData), { media, toml: false })
    if (!fields.length) continue
    const { name, label } = called(path)
    const item = { name, label, type: 'file', path, ...(list ? { list } : {}), fields }
    found.push({
      name,
      label,
      type: 'file',
      path,
      count: 1,
      fields: shown(fields),
      left,
      chosen: false,
      item,
    })
  }
  return { found: found.filter(({ count }) => count), skipped, ...(media ? { media } : {}) }
}

const configOf = (content: Data[], media?: Library): string =>
  new Document({
    ...(media ? { media: { input: media.input, output: media.output } } : {}),
    content,
    // Pages CMS takes keys no field describes out of a file, unless it is told not to
    settings: { content: { merge: true } },
  }).toString({ lineWidth: 0 })

/** The `.pages.yml` of what was chosen, each with the name the person gave it. */
export const configText = (
  { found, media }: Proposal,
  chosen: { name: string; label?: string }[],
): string =>
  `# What can be edited on this website: https://pagescms.org/docs/configuration/\n${configOf(
    found.flatMap(({ name, item }) => {
      const choice = chosen.find((each) => each.name === name)
      return choice ? [{ ...item, label: choice.label?.trim() || item.label }] : []
    }),
    media,
  )}`
