// SPDX-License-Identifier: Apache-2.0
/**
 * What the Astro and the Hugo project share (docs/spec/editors/website-app.md, Export): the
 * website folder's own files (`htmlFolder`) taken apart, each page's texts out of its markup.
 * No framework is named here; how each writes the parts is in ./astro and ./hugo.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { contentDigest } from '@gladoffice/platform/content-digest'
import { chroma, contrastRatio } from '../../utils/color'
import { uniqueSlug } from './assets'
import type { SiteBlog } from './site-blog'

export type Files = Map<string, string | Uint8Array>

export const VIEWPORT = 'width=device-width,initial-scale=1'

/** a URL with a scheme, from the root or a fragment: the same on every page */
const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i

/** the folder's CSS `url()`s from the site's root, `root` before them */
export const rootUrls = (css: string, dir: string, root = '/') =>
  css.replace(
    /url\((["']?)(?![a-z][a-z0-9+.-]*:|\/|#)([^)"']+)\1\)/gi,
    (_, q: string, path: string) =>
      `url(${q}${root}${dir && path.startsWith('../') ? path.slice(3) : dir + path}${q})`,
  )

/** a page of the folder, parsed, its links to moved pages pointed at their new place */
function parsed(source: string, moved: Map<string, string>): Document {
  const doc = new DOMParser().parseFromString(trustedHtml(source), 'text/html')
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href')!
    const at = href.search(/[?#]/)
    const to = moved.get(at < 0 ? href : href.slice(0, at))
    if (to) a.setAttribute('href', at < 0 ? to : to + href.slice(at))
  }
  return doc
}

/** the page's own paths from the site's `root`, but for a script's src (`rootScripts`) */
function fromRoot(doc: Document, root: string) {
  const attrs = ['src', 'href', 'poster', 'data-src', 'data-href', 'data-model3d-src']
  for (const el of doc.querySelectorAll('*:not(script)'))
    for (const attr of attrs) {
      const value = el.getAttribute(attr)
      if (value && !ABSOLUTE.test(value)) el.setAttribute(attr, root + value)
    }
  for (const el of doc.querySelectorAll('[style*="url("]'))
    el.setAttribute('style', rootUrls(el.getAttribute('style')!, '', root))
}

/** the header's menu opens over the article: its band does not clip it */
export const HEADER_CSS =
  '.site-header{position:relative;z-index:10}.site-header :is(.artboard-frame,.artboard-scale,[data-artboard-page]){overflow-y:visible!important}'

/**
 * A band page of the folder (`withBands`) for the generated pages: with `scripts` its runtime too
 * (the header's menu), else none, so a page runs one runtime. The generated pages are in folders
 * (blog/, tag/<name>/), so its paths start at `root`; a script's src only in its written markup
 * (`rootScripts`), as it is a Trusted Types sink.
 */
export function bandPage(
  source: string,
  name: string,
  scripts: boolean,
  moved: Map<string, string>,
  root = '/',
): { head: Element[]; body: HTMLElement } {
  const doc = parsed(source, moved)
  const head = [...doc.head.querySelectorAll('script')]
  if (!scripts) for (const el of doc.querySelectorAll('script')) el.remove()
  // one colour scheme toggle: the footer's (it sits after the page); one main landmark and
  // one skip link: the article layout's main and the header's link to it
  if (name === 'header') doc.querySelector('.gc-scheme-row')?.remove()
  else for (const el of doc.querySelectorAll('.gl-skip')) el.remove()
  for (const el of doc.querySelectorAll('main.gl-main')) el.replaceWith(...el.childNodes)
  fromRoot(doc, root)
  return { head: scripts ? head : [], body: doc.body }
}

export const rootScripts = (markup: string, root = '/') =>
  markup.replace(/(<script\b[^>]*\ssrc=")(?![a-z][a-z0-9+.-]*:|\/|#)/gi, `$1${root}`)

/** a designed page of the folder: what the layout of every page does not have, and its texts */
interface DesignedPage {
  /** its own head tags: description, share and icon tags, scripts */
  head: Element[]
  body: HTMLElement
  title: string
  lang: string
  rtl: boolean
  /** a viewport that is not the layout's */
  viewport?: string
  icon?: string
  /**
   * Each text of the body that is not blank, outside scripts and styles, by its element's role
   * (else its type) and id, so editing one text moves no other key; a second text of one element
   * gets `-2` and so on
   */
  text: Record<string, string>
  /** the body's written markup with `write(key)` where each text was */
  withTexts: (markup: string, write: (key: string) => string) => string
}

export function designedPage(
  source: string,
  /** page files that moved: a post to blog/<slug>/, a page whose name a route took */
  moved: Map<string, string>,
  /** a framework that does not tell some keys apart gives them one spelling */
  keyOf = (key: string) => key,
  /** for the page not found, which a server shows at any address: its paths start here */
  root?: string,
): DesignedPage {
  const doc = parsed(source, moved)
  let viewport: string | undefined
  let icon: string | undefined
  const head: Element[] = []
  for (const el of doc.head.children) {
    const tag = el.localName
    const name = el.getAttribute('name')
    const href = el.getAttribute('href') ?? ''
    if (tag === 'title') continue
    if (tag === 'meta' && (el.hasAttribute('charset') || name === 'generator')) continue
    if (tag === 'meta' && name === 'viewport') {
      const content = el.getAttribute('content')
      if (content && content !== VIEWPORT) viewport = content.replace(/[^\w=,.:-]/g, '')
      continue
    }
    // the layout's fonts and shared CSS, and the page's CSS, which the framework links
    if (tag === 'link' && /^(fonts\/fonts\.css|tokens\.css|css\/[^/]+\.css)$/.test(href)) continue
    // the layout links the site's one icon, for the generated pages too
    if (tag === 'link' && /(^|\s)icon(\s|$)/i.test(el.getAttribute('rel') ?? '')) {
      icon = href
      continue
    }
    head.push(el)
  }
  if (root) fromRoot(doc, root)
  const { body } = doc
  const mark = `glad-text-${crypto.randomUUID()}-`
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const t = node as Text
    if (t.data.trim() && !t.parentElement?.closest('script, style, textarea')) nodes.push(t)
  }
  // the page's title has the key `title` beside them
  const text: Record<string, string> = { title: doc.title }
  const keys: string[] = []
  nodes.forEach((node, i) => {
    const value = node.data
    const lead = /^\s*/.exec(value)![0]
    const trail = /\s*$/.exec(value)![0]
    const el = node.parentElement?.closest('[data-el-id]')
    const base = el
      ? keyOf(
          `${el.getAttribute('data-role') || el.getAttribute('data-el-type') || 'text'}-${el.getAttribute('data-el-id')}`,
        )
      : 'text'
    let key = el ? base : `${base}-1`
    for (let n = 2; key in text; n++) key = `${base}-${n}`
    keys.push(key)
    text[key] = value.slice(lead.length, value.length - trail.length)
    node.replaceWith(lead, doc.createComment(`${mark}${i}`), trail)
  })
  return {
    head,
    body,
    title: doc.title,
    lang: (doc.documentElement.lang || 'en').replace(/[^a-zA-Z0-9-]/g, ''),
    rtl: doc.documentElement.dir === 'rtl',
    ...(viewport ? { viewport } : {}),
    ...(icon === undefined ? {} : { icon }),
    text,
    withTexts: (markup, write) =>
      markup.replace(new RegExp(`<!--${mark}(\\d+)-->`, 'g'), (_, n: string) =>
        write(keys[Number(n)]!),
      ),
  }
}

/**
 * the site's initial on the design's most colourful colour of its five most used
 * (`tokens.css` lists them most used first), in white or near-black, whichever reads better
 */
function initialIcon(title: string, tokens: string): string {
  const colors = [...tokens.matchAll(/--color-\d+:\s*(#[0-9a-f]{6})\b/gi)]
    .slice(0, 5)
    .map((m) => m[1]!.toLowerCase())
  const fill = colors.reduce((a, c) => (chroma(c) > chroma(a) ? c : a), colors[0] ?? '#333333')
  const ink =
    contrastRatio(fill, '#ffffff') >= contrastRatio(fill, '#111111') ? '#ffffff' : '#111111'
  const letter = /[\p{L}\p{N}]/u.exec(title)?.[0]?.toUpperCase() ?? 'G'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${fill}"/><text x="32" y="45" font-family="system-ui,sans-serif" font-size="38" font-weight="700" text-anchor="middle" fill="${ink}">${letter}</text></svg>\n`
}

/**
 * The one icon every page links: the site's own from the root (an SVG one is never a file: its
 * data URL), else one of its initial, which `svg` holds for /favicon.svg; without a link the
 * browser asks for a missing /favicon.ico
 */
export function siteIcon(
  folder: Files,
  linked: string | undefined,
  title: string,
): { href: string; svg?: string } {
  const own = [...folder.keys()].find((path) => /^favicon\.(png|jpg|webp|gif|ico)$/.test(path))
  if (own) return { href: `/${own}` }
  if (linked?.startsWith('data:')) return { href: linked }
  return { href: '/favicon.svg', svg: initialIcon(title, String(folder.get('tokens.css') ?? '')) }
}

/** where each file of the folder goes in a project */
interface Places {
  /** the home page's header and footer bands (`withBands`): parts, not pages */
  band(name: 'header' | 'footer', source: string, css: string | undefined): void
  /** `css`: the name of its own stylesheet, as `style` gets it */
  page(slug: string, source: string, css: string | undefined): void
  /** `shared`: the layout of every page links it */
  style(name: string, css: string, shared: boolean): void
  /** the folder's own README */
  notes(text: string | Uint8Array): void
  /** served as it is */
  file(path: string, data: string | Uint8Array): void
}

/** page files that are not where the folder has them: the posts, `root` before their address */
export const movedPages = (blog: SiteBlog | undefined, root = '/') =>
  new Map<string, string>(blog?.posts.map((p) => [p.file, `${root}blog/${p.slug}/`]))

/** Gives each file of the folder its place; a post's page and its CSS have none (`postFiles`). */
export function placeFiles(folder: Files, blog: SiteBlog | undefined, places: Places) {
  const posts = new Set(blog?.posts.map((p) => p.file))
  const own = (html: string) =>
    [...html.matchAll(/<link\b[^>]*\shref="css\/([^"/]+)\.css"/g)]
      .map(([, name]) => name!)
      .find((name) => name !== 'site')
  const ofPosts = new Set([...posts].map((file) => own(String(folder.get(file)))))
  // one table of all stylesheets: a page's does not take the name of a shared one
  const taken = new Set(['site', 'tokens', ...(blog ? ['article'] : [])])
  const names = new Map([['site', 'site.css']])
  for (const path of folder.keys()) {
    const name = /^css\/(.+)\.css$/.exec(path)?.[1]
    if (name && name !== 'site' && !ofPosts.has(name))
      names.set(name, `${uniqueSlug(name, taken)}.css`)
  }
  const cssOf = (html: string) => names.get(own(html) ?? '')
  for (const [path, data] of folder) {
    const css = /^css\/(.+)\.css$/.exec(path)
    const band = path === blog?.header ? 'header' : path === blog?.footer ? 'footer' : undefined
    if (band && typeof data === 'string') {
      places.band(band, data, cssOf(data))
    } else if (path.endsWith('.html') && typeof data === 'string') {
      if (posts.has(path)) continue
      places.page(path.slice(0, -'.html'.length), data, cssOf(data))
    } else if (path === 'README.md') places.notes(data)
    else if ((css || path === 'tokens.css') && typeof data === 'string') {
      const name = css ? names.get(css[1]!) : path
      if (name) places.style(name, data, path === 'tokens.css' || path === 'css/site.css')
    } else places.file(path, data)
  }
}

/**
 * The folder with its `assets/` named after their content and not numbered: an article edited in
 * a repository keeps its pictures when the design has other ones (docs/spec/publish-site.md, 7).
 * `site` is the website's own address, below which the pages name them too.
 */
export async function stableAssets(folder: Files, site?: string): Promise<Files> {
  const names = new Map<string, string>()
  for (const [path, data] of folder) {
    if (!path.startsWith('assets/')) continue
    const digest = await contentDigest(
      typeof data === 'string' ? new TextEncoder().encode(data) : data,
    )
    names.set(path, `assets/${digest.slice(0, 16)}${path.slice(path.lastIndexOf('.'))}`)
  }
  const renamed = (text: string) =>
    text.replace(/https?:\/\/[^\s"'<>()]*|\bassets\/[\w-]+\.\w+/gi, (found) => {
      const base = site && found.startsWith(site) ? site : ''
      return base + (names.get(found.slice(base.length)) ?? found.slice(base.length))
    })
  return new Map(
    [...folder].map(([path, data]) => [
      names.get(path) ?? path,
      typeof data === 'string' ? renamed(data) : data,
    ]),
  )
}
