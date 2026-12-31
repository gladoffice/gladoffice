// SPDX-License-Identifier: Apache-2.0
// An entry as its website shows it, built from data for a frame that runs no script of the repository
// (docs/spec/site-content.md, 8). The markup is that of the Astro export's post page
// (packages/artboard/src/export/html/astro-blog.ts, POST_PAGE and ARTICLE_LAYOUT) and the Hugo export's.
import type * as Safe from '@gladoffice/viewer-email/sanitize'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { Marked } from 'marked'
import type { Media } from './config'
import { isData, type Data } from './data'
import { BODY } from './entry'
import { mediaPath } from './files'
import type { OpenContent } from './repository'

/** an Astro and a Hugo project of GladOffice: its stylesheets in the order the site loads them, and its texts */
const PROJECTS = [
  {
    styles: ['src/styles/tokens.css', 'src/styles/site.css', 'src/styles/article.css'],
    texts: 'src/content/blog.json',
  },
  {
    styles: ['static/tokens.css', 'static/css/site.css', 'static/css/article.css'],
    texts: 'assets/blog.json',
  },
]
const PICTURE = /(<img\b[^>]*?\ssrc=")([^"]*)"/gi

const marked = new Marked()
/** a browser goes by a picture's bytes, but for SVG */
const dataUrl = (bytes: Uint8Array, path: string) =>
  bytesToDataUrl(bytes, /\.svg$/i.test(path) ? 'image/svg+xml' : 'image/png')
const said = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? escapeMarkup(value).trim() : ''

export type Added = { path: string; content: Uint8Array }

/** The pictures of a website as `data:` addresses, each fetched once; '' for one that is elsewhere. */
export function pictureReader(content: Pick<OpenContent, 'bytes'>, media: Media[]) {
  const pictures = new Map<string, Promise<string>>()
  function fromRepository(path: string): Promise<string> {
    const known = pictures.get(path)
    if (known) return known
    const made = content.bytes(path).then((bytes) => (bytes ? dataUrl(bytes, path) : ''))
    // one that failed is asked for again
    made.catch(() => pictures.delete(path))
    pictures.set(path, made)
    return made
  }
  /** `added` holds the pictures that are not in the repository yet */
  return async (address: string, added: Added[] = []): Promise<string> => {
    const path = mediaPath(address, media)
    if (path === undefined) return ''
    const own = added.find((each) => each.path === path)
    return own ? dataUrl(own.content, path) : fromRepository(path).catch(() => '')
  }
}

/**
 * The preview of a website's articles, or none where the site has no article design of ours. The page
 * it makes is for the content origin's `show` frame. `safe` needs a DOM.
 */
export async function openPreview(
  content: Pick<OpenContent, 'paths' | 'read' | 'bytes'>,
  media: Media[],
  safe: Pick<typeof Safe, 'sanitizeHtml' | 'localCss' | 'bodyDocument'>,
  read = pictureReader(content, media),
) {
  const [found] = PROJECTS.flatMap(({ styles, texts }) => {
    const article = styles.at(-1)!
    const path = content.paths().find((path) => `/${path}`.endsWith(`/${article}`))
    return path === undefined ? [] : { folder: path.slice(0, -article.length), styles, texts }
  })
  if (!found) return undefined
  const { folder, styles, texts } = found
  const sheets = await Promise.all(styles.map((name) => content.read(folder + name)))
  // no text of a sheet ends the style element it stands in
  const css = safe
    .localCss(sheets.map((sheet) => sheet?.text ?? '').join('\n'))
    .replace(/<\//g, '<\\/')
  const site = await content.read(folder + texts).then((file) => {
    try {
      return JSON.parse(file?.text ?? '') as unknown
    } catch {
      return undefined
    }
  })
  const { lang, dir } = isData(site) ? site : {}
  const language = typeof lang === 'string' && /^[\w-]+$/.test(lang) ? lang : 'en'

  /** the page for `values` */
  return async (values: Data, added: Added[] = []) => {
    const picture = (address: string) => read(address.replace(/&amp;/g, '&'), added)
    const body = marked.parse(String(values[BODY] ?? ''), { async: false })
    const addresses = [...new Set([...body.matchAll(PICTURE)].map(([, , address]) => address!))]
    const data = new Map(
      await Promise.all(addresses.map(async (each) => [each, await picture(each)] as const)),
    )
    const shown = body.replace(PICTURE, (_, start, address) => `${start}${data.get(address)}"`)

    const [title, author, category, lead] = ['title', 'author', 'category', 'lead'].map((name) =>
      said(values[name]),
    )
    const image = typeof values.image === 'string' ? await picture(values.image) : ''
    const tags = (Array.isArray(values.tags) ? values.tags : []).map(said).filter(Boolean)
    const date = new Date(typeof values.date === 'string' ? values.date : NaN)
    const day = Number.isNaN(date.valueOf())
      ? ''
      : new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).format(date)
    const article = [
      category && `<p class="article__category">${category}</p>`,
      `<h1 class="article__title">${title}</h1>`,
      `<p class="article__meta">${[escapeMarkup(day), author].filter(Boolean).join(' · ')}</p>`,
      lead && `<p class="article__lead">${lead}</p>`,
      image &&
        `<figure class="article__picture"><img src="${image}" alt="${said(values.imageAlt)}"></figure>`,
      `<div class="article__body">${await safe.sanitizeHtml(shown, [], { whole: false })}</div>`,
      tags.length &&
        `<p class="article__tags">${tags.map((tag) => `<span>${tag}</span>`).join('')}</p>`,
    ]
    return safe.bodyDocument(
      `<div class="standard-page" lang="${language}" dir="${dir === 'rtl' ? 'rtl' : 'ltr'}"><main class="article"><article>${article.filter(Boolean).join('\n')}</article></main></div>`,
      `body{margin:0}\n${css}`,
    )
  }
}
