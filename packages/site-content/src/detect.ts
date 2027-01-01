// SPDX-License-Identifier: Apache-2.0
// A .pages.yml for a website that has none, from its folders and a few of its files
// (docs/spec/site-content.md, 11). Its keys are those of https://pagescms.org/docs/configuration/.
import { Document } from 'yaml'
import { isData, type Data } from './data'
import { bodyField, fieldsOf, isPicture, labelOf, most, type Library } from './detect-fields'
import { BODY, readEntry } from './entry'
import { entriesIn } from './files'
import { projectAt } from './project'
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
const mostly = <T>(all: T[], is: (each: T) => boolean) => all.filter(is).length * 2 > all.length

interface Group {
  root: string
  extension: string
  files: string[]
  exclude: string[]
  subfolders: boolean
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
  // years and months belong to the folder above
  const homeOf = (path: string) => folderOf(path).replace(/(?:\/(?:\d{4}|\d\d))+$/, '')
  for (const path of articles) {
    count(direct, homeOf(path))
    if (/^index\./i.test(nameOf(path))) count(bundles, homeOf(folderOf(path)))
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
      if (deeper && !direct.has(section)) return parts.slice(0, i + 3).join('/')
      // folders of one page each are the articles of the folder above
      const above = folderOf(section)
      const page = path.startsWith(`${section}/index.`) && (bundles.get(above) ?? 0) > 1
      const more = (each: string) => each !== path && each.startsWith(`${section}/`)
      return page && !articles.some(more) ? above : section
    }
    return undefined
  }
  /** the highest folder with several articles */
  function other(path: string): string | undefined {
    const parts = folderOf(path).split('/')
    for (let i = 1; i <= parts.length; i++) {
      const folder = parts.slice(0, i).join('/')
      if ((direct.get(folder) ?? 0) > 1 || (bundles.get(folder) ?? 0) > 1) return folder
    }
    return undefined
  }

  const groups = new Map<string, Group>()
  function put(path: string, root: string | undefined) {
    if (!root) return
    const extension = extensionOf(path)
    const key = `${root}\n${extension}`
    const group = groups.get(key) ?? { root, extension, files: [], exclude: [], subfolders: true }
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
  // a folder that is one page, and data that is one file
  const roots = [...groups.values()].filter(({ root, files, extension }) =>
    DATA.test(`.${extension}`)
      ? files.length > 1
      : files.some((path) => path !== `${root}/index.${extension}`),
  )
  return {
    others,
    groups: roots
      .map(({ root, extension }): Group => {
        const subfolders = !roots.some((each) => each.root.startsWith(`${root}/`))
        const filename = { template: `a.${extension}`, field: false }
        // what is sampled and counted is what the list will show
        const all = entriesIn({ path: root, filename, subfolders, exclude: [] }, paths)
        const files = all.map(({ path }) => path)
        const exclude = [...new Set(files.map(nameOf).filter((name) => NO_ARTICLE.test(name)))]
        const articles = files.filter((path) => !exclude.includes(nameOf(path)))
        return { root, extension, files: articles, exclude, subfolders }
      })
      .filter(({ files }) => files.length)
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
  const inFolder = mostly(names, (parts) => parts.length > 1 && parts.at(-1) === 'index')
  const own = names.map((parts) => (inFolder ? parts.slice(0, -1) : parts))
  const dated = mostly(own, (parts) => /^\d{4}-\d\d-\d\d-/.test(parts.at(-1) ?? ''))
  const above = own.map((parts) => parts.slice(0, -1).join('/'))
  const inMonths = mostly(above, (each) => /^\d{4}\/\d\d$/.test(each))
  const inYears = mostly(above, (each) => /^\d{4}$/.test(each))
  const folder = inYears ? '/{year}/' : inMonths ? '/{year}/{month}/' : ''
  return `${folder}${dated ? '{year}-{month}-{day}-' : ''}{primary}${inFolder ? '/index' : ''}.${extension}`
}

interface Sample {
  path: string
  values: Data
  /** the text below the front matter */
  body: string
}

function picturesOf(value: unknown): string[] {
  if (typeof value === 'string') return isPicture(value) && !/\s/.test(value) ? [value] : []
  return Array.isArray(value) || isData(value) ? Object.values(value).flatMap(picturesOf) : []
}

/** The library the articles take their pictures from: a folder, and how they write it. */
function mediaIn(
  groups: { root: string; samples: Sample[] }[],
  paths: string[],
): Library | undefined {
  const files = new Map<string, string[][]>()
  for (const path of paths.filter(isPicture))
    files.set(nameOf(path), [...(files.get(nameOf(path)) ?? []), path.split('/')])
  const uses: { roots: string; shared: string[] }[] = []
  const all = groups.map(({ root, samples }) => ({
    samples,
    /** the folder of their website, where the repository has several */
    home: projectAt(paths, root)?.folder ?? '',
  }))
  const placed = all.flatMap(({ home, samples }) => samples.map((each) => ({ ...each, home })))
  for (const { path, values, body, home } of placed) {
    const own = path.split('/')
    /** how many steps a file is away from the article */
    const wayTo = (file: string[]) => {
      const fork = file.findIndex((part, i) => part !== own[i])
      return file.length - 2 * (fork < 0 ? file.length : fork)
    }
    const inText = [
      ...body.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)|<img[^>]*?\ssrc=["']([^"']+)/g),
    ].map(([, a, b]) => (a ?? b)!)
    for (const address of [...picturesOf(values), ...inText]) {
      const parts = address.replace(/[?#].*$/, '').split('/')
      if (parts.length < 2 || /^(?:[a-z]+:|\/\/)/i.test(address)) continue
      let best: { file: string[]; same: number } | undefined
      for (const file of files.get(parts.at(-1)!) ?? []) {
        // an address that goes up says itself where the file is
        if (parts[0] !== '..' && !file.join('/').startsWith(home)) continue
        let same = 0
        while (
          same < parts.length &&
          same < file.length &&
          parts.at(-1 - same) === file.at(-1 - same)
        )
          same++
        if (!best || same > best.same || (same === best.same && wayTo(file) < wayTo(best.file)))
          best = { file, same }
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
        !(
          address === `/${file.at(-1)}` &&
          /^(?:public|static)?$/.test(file.slice(0, -1).join('/').slice(home.length))
        )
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
  const home = most(all.map((each) => each.home)) ?? ''
  const below = paths.flatMap((path) => (path.startsWith(home) ? [path.slice(home.length)] : []))
  // Hugo and Astro serve their static folder alone
  const served = below.some((path) => /^(?:src\/)?content\//.test(path))
    ? below.filter((path) => /^(?:public|static)\//.test(path))
    : below
  const input = most(served.filter(isPicture).flatMap((path) => usual.exec(path)?.[0] ?? []))
  return input
    ? { input: home + input, output: `/${input.replace(/^(?:public|static)\//i, '')}` }
    : undefined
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
        if (!isData(values)) return []
        if (structured) return [{ path, values, body: '' }]
        const { [BODY]: body, ...front } = values
        return [{ path, values: front, body: String(body) }]
      } catch {
        return []
      }
    })
    const { root: path, files } = group
    if (samples.length * 2 <= texts.length) {
      if (texts.length && !structured)
        skipped.push({ path, count: files.length, reason: 'unreadable' })
      return []
    }
    const described = samples.filter(({ values }) => Object.keys(values).length)
    if (described.length * 2 < samples.length) return []
    const toml = mostly(texts, ({ text }) => /^\ufeff?\+\+\+/.test(text))
    return [{ ...group, structured, samples, toml }]
  })
  const media = mediaIn(read, paths)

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
    const { root, extension, files, exclude, subfolders, samples, structured, toml } = group
    const { fields, left } = fieldsOf(
      samples.map(({ values }) => values),
      { media, toml },
    )
    if (!structured)
      fields.push(
        bodyField(
          samples.map(({ body }) => body),
          extension.toLowerCase(),
        ),
      )
    const twin = read.find((each) => each.root === root)!.extension !== extension
    const { name, label } = called(root, twin ? extension : undefined)
    const view = viewOf(fields)
    const template = filenameOf(group)
    const item: Data = {
      name,
      label,
      type: 'collection',
      path: root,
      ...(toml ? { format: 'toml-frontmatter' } : {}),
      filename: view?.primary ? template : { template, field: 'create' },
      ...(subfolders ? {} : { subfolders }),
      ...(exclude.length ? { exclude } : {}),
      ...(view ? { view } : {}),
      fields,
    }
    return {
      name,
      label,
      type: 'collection',
      path: root,
      count: files.length,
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
  return { found, skipped, ...(media ? { media } : {}) }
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
