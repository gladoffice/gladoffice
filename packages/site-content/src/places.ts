// SPDX-License-Identifier: Apache-2.0
// What the fields of a collection are for a person who writes, and where the website shows them
// (docs/spec/site-content.md, 1, C and The address of the website).
import { articleName } from '@gladoffice/platform/github-place'
import type { Collection, Field, SingleFile } from './config'
import { isData } from './data'
import { BODY, readEntry } from './entry'
import { localeOf, primaryField } from './files'
import type { OpenContent } from './repository'

export interface Places {
  /** with a text, the entry is a page to write on */
  title?: Field
  text?: Field
  cover?: Field
  /** what the cover shows, in words */
  alt?: Field
  date?: Field
  /** `draft: true` keeps an article off the website */
  draft?: Field
}

/** by the configuration alone, never by an entry's values */
export function placesOf(content: Collection | SingleFile): Places {
  // the fields are those of each item
  if (content.type === 'file' && content.list) return {}
  const fields = content.fields.filter((each) => !each.list && !each.hidden && !each.readonly)
  /** the one with one of the names, in their order; else the first of the type */
  const first = (type: string, names: string[]) => {
    const found = fields.filter((each) => each.type === type)
    return names.map((name) => found.find((each) => each.name === name)).find(Boolean) ?? found[0]
  }
  const called = (type: string, names: string[]) =>
    fields.find((each) => each.type === type && names.includes(each.name))
  const plain = { fields: [], sort: [], search: [], descending: false }
  const primary = primaryField({
    view: content.type === 'collection' ? content.view : plain,
    fields,
  })
  const title = called('string', primary ? [primary] : [])
  const text = first('rich-text', [BODY])
  const cover = first('image', ['image', 'cover', 'hero', 'thumbnail', 'banner'])
  const alt = cover && called('string', [`${cover.name}Alt`, `${cover.name}_alt`, 'alt'])
  const date = first('date', ['date', 'published', 'pubDate'])
  const draft = called('boolean', ['draft'])
  return {
    ...(title ? { title } : {}),
    ...(text ? { text } : {}),
    ...(cover ? { cover } : {}),
    ...(alt ? { alt } : {}),
    ...(date ? { date } : {}),
    ...(draft ? { draft } : {}),
  }
}

/** whether a collection holds what a person calls articles */
export const isArticles = ({ name }: Pick<Collection, 'name'>): boolean =>
  /^(?:posts?|blog|articles?|news)$/i.test(name)

const CONFIGURATION = /(?:^|\/)astro\.config\.(?:mjs|js|ts)$/
const TEXTS = /(?:^|\/)src\/content\/blog\.json$/
const ARTICLE = /(?:^|\/)src\/pages\/blog\/\[\.\.\.slug\]\/index\.astro$/
/** the same page of the Hugo project, behind the project's folder */
const HUGO_ARTICLE = /^(.*\/)?layouts\/blog\/page\.html$/

/** where Hugo puts the page of a content file: at its `url`, else at its path below `content/` */
function hugoPlace(below: string, text: string | undefined, collection: Collection): string {
  try {
    const values = text && readEntry(text, collection)
    if (isData(values) && typeof values.url === 'string' && values.url.startsWith('/'))
      return values.url.replace(/^\/+/, '')
  } catch {
    // front matter with a mistake
  }
  // the project's settings give `index_.md` the address `index`
  const name = articleName('hugo', `content/${below}`)
  return `${(name === undefined ? below : `blog/${name}`)
    .replace(/\.[^./]+$/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')}/`
}

/** what the website is called and where it is; what is not known is left out */
export async function websiteOf(
  content: Pick<OpenContent, 'paths' | 'load' | 'textAt' | 'homepage' | 'repository'>,
) {
  const paths = content.paths()
  const ours = paths.some((path) => ARTICLE.test(path))
  const page = ours ? undefined : paths.find((path) => HUGO_ARTICLE.test(path))
  /** the folder of the Hugo project, '' at the root */
  const hugo = page?.replace(HUGO_ARTICLE, '$1')
  const [configuration, texts] =
    hugo === undefined
      ? [CONFIGURATION, TEXTS].map((name) => paths.find((path) => name.test(path)))
      : [`${hugo}hugo.toml`, `${hugo}assets/blog.json`]
  // without them the website still opens, by the repository's name
  await content
    .load([configuration, texts].filter((path) => path !== undefined))
    .catch(() => undefined)
  const site = /^\s*(?:site:|baseURL\s*=)\s*(["'])(https?:\/\/[^"'\s]+)\1/m.exec(
    (configuration && content.textAt(configuration)) || '',
  )?.[2]
  let name: unknown
  try {
    const said: unknown = JSON.parse((texts && content.textAt(texts)) || '')
    name = isData(said) ? said.site : undefined
  } catch {
    // the repository's name does
  }
  const found = site ?? content.homepage
  const address = found && /^https?:\/\//.test(found) ? URL.parse(found)?.href : undefined
  return {
    name: typeof name === 'string' && name.trim() ? name.trim() : content.repository.split('/')[1]!,
    ...(address ? { address } : {}),
    /** where an entry is on the website: known for the projects GladOffice makes */
    addressOf(path: string, collection: Collection): string | undefined {
      if (!address || !isArticles(collection)) return address
      const own = localeOf(path, collection).path
      const root = `${hugo}content/`
      let place: string
      if (ours) place = `blog/${own.slice(collection.path.length + 1).replace(/\.[^./]+$/, '')}/`
      else if (hugo !== undefined && own.startsWith(root))
        place = hugoPlace(own.slice(root.length), content.textAt(path), collection)
      else return address
      const parts = place.split('/').map(encodeURIComponent)
      return new URL(parts.join('/'), address.replace(/\/?$/, '/')).href
    },
  }
}
export type Website = Awaited<ReturnType<typeof websiteOf>>
