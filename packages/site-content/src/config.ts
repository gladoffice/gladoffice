// SPDX-License-Identifier: Apache-2.0
// The content of a repository as its .pages.yml describes it (docs/spec/site-content.md, 2). The
// format is Pages CMS's (https://pagescms.org/docs/configuration/).
import { isData, type Data } from './data'
import { BODY } from './entry'
import { DataError, readData } from './yaml-edit'

export const CONFIG_FILE = '.pages.yml'

const FIELD_TYPES = [
  'string',
  'text',
  'rich-text',
  'code',
  'number',
  'boolean',
  'date',
  'select',
  'color',
  'image',
  'file',
  'reference',
  'object',
] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export interface Field {
  name: string
  label: string
  /** `other` is shown and never changed */
  type: FieldType | 'other'
  description?: string
  required: boolean
  readonly: boolean
  hidden: boolean
  default?: unknown
  /** several values */
  list?: { min?: number; max?: number }
  pattern?: { regex: RegExp; message?: string }
  /** a value for each language, `{ en: …, fr: … }` */
  localized: boolean
  options: Data
  /** of an object */
  fields: Field[]
}

/**
 * `text` is edited as it is; `other` is shown and never changed. The two kinds of front matter differ
 * for a new file alone: one that is there says itself which it has.
 */
export type Format = 'front-matter' | 'toml-front-matter' | 'yaml' | 'json' | 'text' | 'other'

export interface Locales {
  codes: { code: string; label: string }[]
  default: string
  /** one file per language, or all in one file */
  scheme: 'files' | 'fields'
  /** where the language stands in a file's path */
  place?: {
    at: 'prefix' | 'suffix' | 'root' | 'collection' | 'parent' | 'custom'
    separator: string
    after?: string
    /** the default language has no mark */
    omit: boolean
  }
}

interface Content {
  name: string
  label: string
  path: string
  format: Format
  fields: Field[]
  locales?: Locales
  may: { create: boolean; rename: boolean; delete: boolean }
}
export interface Collection extends Content {
  type: 'collection'
  filename: { template: string; field: boolean | 'create' }
  subfolders: boolean
  exclude: string[]
  view: {
    fields: string[]
    primary?: string
    sort: string[]
    search: string[]
    by?: string
    descending: boolean
  }
}
export interface SingleFile extends Content {
  type: 'file'
  /** the whole file is a list */
  list: boolean
}
export interface Group {
  type: 'group'
  name: string
  label: string
  items: (Collection | SingleFile | Group)[]
}
export type Item = Group['items'][number]

export interface Media {
  name: string
  label: string
  input: string
  output: string
  /** without the dot; none allows all */
  extensions?: string[]
  rename: false | 'safe' | 'random'
  maxBytes?: number
}

export interface SiteConfig {
  items: Item[]
  media: Media[]
  /** what could not be read and is left out, each with its place in the file */
  problems: { at: string; reason: 'name' | 'type' | 'path' | 'twice' | 'pattern' | 'locales' }[]
}

const EXTENSIONS: Record<string, string[]> = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'tif', 'tiff', 'heic'],
  document: ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'odt', 'odp', 'rtf', 'txt', 'md', 'epub'],
  video: ['mp4', 'webm', 'mov', 'ogv', 'm4v', 'mkv', 'avi'],
  audio: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus'],
  compressed: ['zip', 'gz', 'tgz', 'tar', 'rar', '7z', 'bz2'],
  code: ['js', 'mjs', 'ts', 'css', 'html', 'json', 'yml', 'yaml', 'toml', 'xml'],
  font: ['woff2', 'woff', 'ttf', 'otf'],
  spreadsheet: ['xls', 'xlsx', 'csv', 'tsv', 'ods'],
}

const NAME = /^[\w-]+$/
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const texts = (value: unknown) =>
  Array.isArray(value) ? value.filter((each) => typeof each === 'string') : undefined
const count = (value: unknown) => (typeof value === 'number' ? value : undefined)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** a path inside of the repository, without slashes at its ends */
function inside(value: unknown): string | undefined {
  const path = text(value)?.replace(/^\/+|\/+$/g, '')
  return path === undefined ||
    path.split('/').some((part) => /^\.{1,2}$/.test(part)) ||
    /[\\\0]/.test(path)
    ? undefined
    : path
}

function bytesIn(value: unknown): number | undefined {
  if (typeof value === 'number') return value
  const [, amount, unit = 'B'] = /^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB)?$/i.exec(text(value) ?? '') ?? []
  return amount
    ? Math.floor(Number(amount) * 1024 ** ['B', 'KB', 'MB', 'GB'].indexOf(unit.toUpperCase()))
    : undefined
}

/** the extensions a library or a field takes */
export function extensionsIn({ extensions, categories }: Data): string[] | undefined {
  const own = texts(extensions)?.map((each) => each.replace(/^\./, '').toLowerCase())
  return own ?? texts(categories)?.flatMap((each) => EXTENSIONS[each] ?? [])
}

const renameIn = (value: unknown): Media['rename'] =>
  value === 'random' ? 'random' : value === true || value === 'safe' ? 'safe' : false

function formatOf(own: unknown, path: string, fields: boolean): Format {
  if (own === undefined) {
    const extension = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase()
    if (!fields) return 'text'
    if (extension === 'json') return 'json'
    if (extension === 'yml' || extension === 'yaml') return 'yaml'
    return extension === 'toml' ? 'other' : 'front-matter'
  }
  if (own === 'yaml-frontmatter') return 'front-matter'
  if (own === 'toml-frontmatter') return 'toml-front-matter'
  if (own === 'yaml' || own === 'json') return own
  return own === 'raw' || own === 'code' || own === 'datagrid' ? 'text' : 'other'
}

/** The content a `.pages.yml` describes; a text that is no YAML is a `DataError`. */
export function readConfig(source: string): SiteConfig {
  const config = readData(source)
  if (!isData(config)) throw new DataError('The file describes no content.')
  const problems: SiteConfig['problems'] = []
  const problem = (at: string, reason: SiteConfig['problems'][number]['reason']) =>
    void problems.push({ at, reason })
  const components = isData(config.components) ? config.components : {}

  function readField(raw: unknown, at: string, depth: number): Field | undefined {
    if (!isData(raw) || !NAME.test(text(raw.name) ?? '')) return problem(at, 'name')
    const component = text(raw.component)
    const base = component && Object.hasOwn(components, component) && components[component]
    const field: Data = isData(base) ? { ...base, ...raw } : raw
    const name = text(raw.name)!
    // a component may hold itself: that deep no one edits
    const known = FIELD_TYPES.find((type) => type === field.type && depth < 12)
    const options = isData(field.options) ? field.options : {}
    const several = options.multiple ? options.multiple : field.list
    const { min, max } = { ...options, ...(isData(several) ? several : {}) } as Data
    const { regex, message } = isData(field.pattern) ? field.pattern : { regex: field.pattern }
    let pattern: Field['pattern']
    if (typeof regex === 'string')
      try {
        pattern = {
          regex: new RegExp(regex),
          ...(text(message) ? { message: text(message)! } : {}),
        }
      } catch {
        problem(`${at}.pattern`, 'pattern')
      }
    return {
      name,
      label: field.label === false ? '' : (text(field.label) ?? name),
      type: known ?? 'other',
      ...(text(field.description) ? { description: text(field.description)! } : {}),
      required: field.required === true,
      readonly: field.readonly === true,
      hidden: field.hidden === true,
      ...(field.default == null ? {} : { default: field.default }),
      ...(several
        ? {
            list: {
              ...(count(min) === undefined ? {} : { min: count(min)! }),
              ...(count(max) === undefined ? {} : { max: count(max)! }),
            },
          }
        : {}),
      ...(pattern ? { pattern } : {}),
      localized: field.localized === true,
      options,
      fields: known === 'object' ? readFields(field.fields, `${at}.fields`, depth + 1) : [],
    }
  }
  const readFields = (raw: unknown, at: string, depth = 0) =>
    list(raw).flatMap((each, i) => readField(each, `${at}[${i}]`, depth) ?? [])

  function readLocales(own: unknown, at: string): Locales | undefined {
    if (own === undefined || own === false) return undefined
    const shared = isData(config) && isData(config.i18n) ? config.i18n : {}
    const { scheme, path, ...rest } = (isData(own) ? own : {}) as Data
    const labels = new Map<string, string>()
    const codesIn = (value: unknown) =>
      list(value).flatMap((each) => {
        const code = text(isData(each) ? each.code : each)
        if (!code || !NAME.test(code)) return []
        const label = isData(each) ? text(each.label) : undefined
        labels.set(code, label ?? labels.get(code) ?? code)
        return [code]
      })
    const all = codesIn(shared.locales)
    const codes = rest.locales === undefined ? all : codesIn(rest.locales)
    const first = [text(rest.default), text(shared.default), codes[0]].find(
      (code) => code && codes.includes(code),
    )
    const place = isData(path) ? path : {}
    const at_ = text(place.position) as NonNullable<Locales['place']>['at']
    const places =
      place.type === 'folder' ? ['root', 'collection', 'parent', 'custom'] : ['prefix', 'suffix']
    if (!first || (scheme !== 'fields' && !(scheme === 'files' && places.includes(at_))))
      return problem(`${at}.i18n`, 'locales')
    return {
      codes: codes.map((code) => ({ code, label: labels.get(code)! })),
      default: first,
      scheme,
      ...(scheme === 'files'
        ? {
            place: {
              at: at_,
              separator: text(place.separator) ?? '.',
              ...(text(place.after) ? { after: text(place.after)! } : {}),
              omit: place.default === 'omit',
            },
          }
        : {}),
    }
  }

  const taken = new Set<string>()
  function readItem(raw: unknown, at: string): Item | undefined {
    const name = isData(raw) ? text(raw.name) : undefined
    if (!isData(raw) || !name || !NAME.test(name)) return problem(at, 'name')
    const label = text(raw.label) ?? name
    if (raw.type === 'group')
      return { type: 'group', name, label, items: readItems(raw.items, `${at}.items`) }
    if (raw.type !== 'collection' && raw.type !== 'file') return problem(at, 'type')
    if (taken.has(name)) return problem(at, 'twice')
    taken.add(name)
    const path = inside(raw.path)
    if (path === undefined || (!path && raw.type === 'file')) return problem(`${at}.path`, 'path')
    const fields = readFields(raw.fields, `${at}.fields`)
    const may = (what: string) =>
      raw.operations !== false && !(isData(raw.operations) && raw.operations[what] === false)
    const locales = readLocales(raw.i18n, at)
    const shared = {
      name,
      label,
      path,
      fields,
      ...(locales ? { locales } : {}),
      may: { create: may('create'), rename: may('rename'), delete: may('delete') },
    }
    // languages this app cannot tell apart, or a file whose whole content is by language
    const strange =
      (raw.i18n !== undefined && raw.i18n !== false && !locales) || raw.localized === true
    const formatFor = (path: string): Format =>
      strange || (raw.delimiters != null && raw.delimiters !== '---')
        ? 'other'
        : formatOf(raw.format, path, fields.length > 0)
    const shapeFor = (path: string) => {
      const format = formatFor(path)
      // below the front matter there is room for one language
      const one = /front-matter$/.test(format) && locales?.scheme === 'fields'
      const shaped = fields.map((field) =>
        one && field.name === BODY && field.localized
          ? { ...field, type: 'other' as const, localized: false }
          : field,
      )
      return { format, fields: shaped }
    }
    if (raw.type === 'file')
      return { type: 'file', ...shared, ...shapeFor(path), list: raw.list === true }

    const named = isData(raw.filename) ? raw.filename : { template: raw.filename }
    const extension =
      ({ json: 'json', yaml: 'yml', toml: 'toml' } as Data)[text(raw.format) ?? ''] ?? 'md'
    const template = text(named.template) ?? `{year}-{month}-{day}-{primary}.${extension}`
    const view = isData(raw.view) ? raw.view : {}
    const first = isData(view.default) ? view.default : {}
    return {
      type: 'collection',
      ...shared,
      ...shapeFor(template),
      filename: {
        template,
        field: named.field === 'create' || named.field === true ? named.field : false,
      },
      subfolders: raw.subfolders !== false,
      exclude: texts(raw.exclude) ?? [],
      view: {
        fields: texts(view.fields) ?? [],
        ...(text(view.primary) ? { primary: text(view.primary)! } : {}),
        sort: texts(view.sort) ?? [],
        search: texts(view.search) ?? [],
        ...(text(first.sort) ? { by: text(first.sort)! } : {}),
        descending: first.order === 'desc',
      },
    }
  }
  const readItems = (raw: unknown, at: string): Item[] =>
    list(raw).flatMap((each, i) => readItem(each, `${at}[${i}]`) ?? [])

  function readMedia(raw: unknown, i: number): Media | undefined {
    const own: Data =
      typeof raw === 'string' ? { input: raw, output: `/${raw}` } : isData(raw) ? raw : {}
    const input = inside(own.input)
    const output = text(own.output)?.replace(/\/+$/, '')
    if (input === undefined || output === undefined) return problem(`media[${i}]`, 'path')
    const name = text(own.name) ?? 'media'
    const extensions = extensionsIn(own)
    const maxBytes = bytesIn(own.maxsize)
    return {
      name,
      label: text(own.label) ?? name,
      input,
      output,
      ...(extensions ? { extensions } : {}),
      rename: renameIn(own.rename),
      ...(maxBytes ? { maxBytes } : {}),
    }
  }

  const items = readItems(config.content, 'content')
  const media = config.media === undefined ? [] : [config.media].flat()
  return { items, media: media.flatMap((each, i) => readMedia(each, i) ?? []), problems }
}

/** the library of an image or file field, with the field's own limits; none when it is switched off */
export function mediaFor({ media }: SiteConfig, { options, type }: Field): Media | undefined {
  if (options.media === false) return undefined
  const library = media.find(({ name }) => name === options.media) ?? media[0]
  if (!library) return undefined
  const own = extensionsIn(options) ?? library.extensions
  const extensions = own ?? (type === 'file' ? undefined : EXTENSIONS.image)
  const sizes = [bytesIn(options.maxsize), library.maxBytes].filter((size) => size !== undefined)
  return {
    ...library,
    ...(extensions ? { extensions } : {}),
    rename: options.rename === undefined ? library.rename : renameIn(options.rename),
    ...(sizes.length ? { maxBytes: Math.min(...sizes) } : {}),
  }
}

/** every collection and single file, without the groups around them */
export const contentsOf = (items: Item[]): (Collection | SingleFile)[] =>
  items.flatMap((item) => (item.type === 'group' ? contentsOf(item.items) : [item]))
