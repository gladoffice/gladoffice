// SPDX-License-Identifier: Apache-2.0
// Categories every kind shares (docs/spec/office-hidden-data.md, Categories): document
// properties, custom XML, picture metadata, external links, macros.
import { attr, children, walk } from '../xml'
import { jpegMetadata, stripJpegMetadata } from './jpeg'
import { gifMetadata, stripGifMetadata } from './gif'
import { pngMetadata, stripPngMetadata } from './png'
import { stripWebpMetadata, webpMetadata } from './webp'
import { stripTiffMetadata, tiffMetadata } from './tiff'
import { localName, removeEl, textOf, type Pkg } from './pkg'
import type { HiddenItem, HiddenItemField } from './types'

export interface Found {
  count: number
  items: HiddenItem[]
}

export interface Handler {
  inspect(pkg: Pkg): Found | null
  remove(pkg: Pkg): void
}

export const found = (items: (string | HiddenItem)[], count = items.length): Found | null =>
  count
    ? { count, items: items.map((item) => (typeof item === 'string' ? { text: item } : item)) }
    : null

const CORE: Record<string, HiddenItemField> = {
  creator: 'author',
  lastModifiedBy: 'last-modified-by',
  title: 'title',
  subject: 'subject',
  keywords: 'keywords',
  description: 'description',
  category: 'category',
  contentStatus: 'status',
  lastPrinted: 'last-printed',
}
const APP: Record<string, HiddenItemField> = {
  Company: 'company',
  Manager: 'manager',
  HyperlinkBase: 'hyperlink-base',
}

const propertyParts = (pkg: Pkg) => ({
  core: pkg.targets('', 'core-properties')[0],
  app: pkg.targets('', 'extended-properties')[0],
  custom: pkg.targets('', 'custom-properties')[0],
})

/** The named fields of a properties part, with their values. */
function fields(pkg: Pkg, part: string | undefined, labels: Record<string, HiddenItemField>) {
  const root = part ? pkg.xml(part) : null
  return root
    ? children(root)
        .filter((el) => localName(el) in labels)
        .map((el) => ({ el, field: labels[localName(el)]!, value: textOf(el).trim() }))
    : []
}

const customProperties = (pkg: Pkg, part: string | undefined) => {
  const root = part ? pkg.xml(part) : null
  return root ? children(root).filter((el) => localName(el) === 'property') : []
}

export const properties: Handler = {
  inspect(pkg) {
    const { core, app, custom } = propertyParts(pkg)
    return found([
      ...[...fields(pkg, core, CORE), ...fields(pkg, app, APP)]
        .filter((f) => f.value)
        .map((f) => ({ field: f.field, text: f.value })),
      ...customProperties(pkg, custom).map(
        (el) => `${/\sname="([^"]*)"/.exec(el.open)?.[1] ?? ''}: ${textOf(el).trim()}`,
      ),
    ])
  },
  remove(pkg) {
    const { core, app, custom } = propertyParts(pkg)
    for (const f of [...fields(pkg, core, CORE), ...fields(pkg, app, APP)]) removeEl(f.el)
    if (custom) pkg.remove(custom)
  },
}

const customXmlParts = (pkg: Pkg) => [
  ...new Set(
    pkg
      .allRels()
      .filter(([, r]) => r.type === 'customXml' && !r.external && pkg.has(r.part))
      .map(([, r]) => r.part),
  ),
]

export const customXml: Handler = {
  inspect: (pkg) => found(customXmlParts(pkg)),
  remove(pkg) {
    for (const part of customXmlParts(pkg)) pkg.remove(part)
  },
}

// each reader checks the picture's signature: a picture may be stored under any name (`image1.bin`)
const FORMATS = [
  { meta: jpegMetadata, strip: stripJpegMetadata },
  { meta: pngMetadata, strip: stripPngMetadata },
  { meta: webpMetadata, strip: stripWebpMetadata },
  { meta: gifMetadata, strip: stripGifMetadata },
  { meta: tiffMetadata, strip: stripTiffMetadata },
]

const pictures = (pkg: Pkg) =>
  pkg
    .parts()
    .filter((name) => !/\.(xml|rels|vml)$/i.test(name))
    .flatMap((name) =>
      FORMATS.flatMap(({ meta, strip }) => {
        const found = meta(pkg.bytesOf(name)!)
        return found ? [{ name, meta: found, strip }] : []
      }).slice(0, 1),
    )

export const pictureMetadata: Handler = {
  inspect: (pkg) => found(pictures(pkg).map((p) => `${p.name}: ${p.meta.kinds.join(', ')}`)),
  remove(pkg) {
    for (const { name, strip } of pictures(pkg)) pkg.write(name, strip(pkg.bytesOf(name)!))
  },
}

/**
 * Relationships to other files that are not hyperlinks (a hyperlink is content the reader
 * sees). `skip` leaves out sources a kind handles itself (Excel's linked workbooks).
 */
export function externalRels(
  pkg: Pkg,
  skip: (source: string) => boolean = () => false,
): ReturnType<Pkg['allRels']> {
  return pkg
    .allRels()
    .filter(([source, r]) => r.external && r.type !== 'hyperlink' && !skip(source))
}

export const externalLinks: Handler = {
  inspect: (pkg) => found(externalRels(pkg).map(([, r]) => r.target)),
  remove(pkg) {
    for (const [source, r] of externalRels(pkg)) pkg.dropRel(source, r.id)
  },
}

export const macros: Handler = {
  inspect: (pkg) => found(pkg.targets(pkg.main, 'vbaProject')),
  remove(pkg) {
    for (const part of pkg.targets(pkg.main, 'vbaProject')) pkg.remove(part)
  },
}

/** `app.xml`'s lists of parts (sheet names, slide titles), dropped when parts went. */
/**
 * After comments went with their sheet or slide: the entries of the people or author `lists`
 * that no comment left in `commentParts` names (by `refs`, matched to an entry's `id`) go, and
 * a list left empty goes whole.
 */
export function dropUnnamedPeople(
  pkg: Pkg,
  lists: string[],
  commentParts: string[],
  refs: string[],
): void {
  const used = new Set(
    commentParts.flatMap((p) => {
      const root = pkg.xml(p)
      return root ? walk(root).flatMap((el) => refs.map((r) => attr(el, r) ?? '')) : []
    }),
  )
  for (const list of lists) {
    const root = pkg.xml(list)
    const entries = root ? children(root).filter((el) => attr(el, 'id') !== undefined) : []
    const gone = entries.filter((el) => !used.has(attr(el, 'id') ?? ''))
    if (gone.length === entries.length) pkg.remove(list)
    else for (const el of gone) removeEl(el)
  }
}

export function dropPartTitles(pkg: Pkg): void {
  const app = pkg.targets('', 'extended-properties')[0]
  const root = app ? pkg.xml(app) : null
  if (!root) return
  for (const el of children(root))
    if (localName(el) === 'TitlesOfParts' || localName(el) === 'HeadingPairs') removeEl(el)
}

/** Elements anywhere under `root` with one of the local names. */
export const named = (root: ReturnType<Pkg['xml']>, ...names: string[]) =>
  root ? walk(root).filter((el) => names.includes(localName(el))) : []
