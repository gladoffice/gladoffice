// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { ArtboardDocument, ColorScheme } from '../../types'
import { toBase64 } from '@gladoffice/platform/base64'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { exportedSite, htmlPageFiles, playedHtmlFiles } from './bundle'
import { presentEmbed } from '../../embed/embed'

/**
 * The HTML export as Present shows a website or an app (docs/spec/editors.md, Website &
 * App design › Present): the export's own pages, each made one self-contained document,
 * so a sandboxed frame that loads nothing shows it as a browser shows the exported files.
 */

type ExportFiles = Map<string, string | Uint8Array>

export interface PresentedExport {
  /** the file of each page, in page order */
  pages: string[]
  /**
   * a page as one self-contained document; null when the export has no such page. With
   * `anchor` it opens at that element (docs/spec/motion.md, 9.11, In-page links).
   */
  page(file: string, anchor?: string): string | null
  /**
   * the export's big files (clips, large pictures) the pages name by a token instead of a
   * data URL: the frame makes each a blob URL of its own and puts it in their place
   * (docs/spec/editors.md, Website & App design › Present)
   */
  files?: Map<string, Blob>
}

const SCRIPT_MARK = 'gladoffice-present-script:'
const SCRIPT_MARKS = new RegExp(`<!--${SCRIPT_MARK}(\\d+)-->`, 'g')

/** a file at least this big goes to the frame as a blob, not a data URL in the page */
const BLOB_BYTES = 64 * 1024

/** media types of the files the export writes, by extension (`./assets`, fonts) */
const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  weba: 'audio/webm',
  flac: 'audio/flac',
  glb: 'model/gltf-binary',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
}

/** `a/./b/../c` → `a/c` */
function normalize(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part !== '.' && part !== '') out.push(part)
  }
  return out.join('/')
}

/**
 * `script` with `text`, written into the serialised document where a comment now stands
 * (`SCRIPT_MARKS`): a script's text setters are TrustedScript sinks, and a data script, which
 * has not run, is checked again on any change to its children (WebKit and Chromium;
 * architecture.md, Trusted Types)
 */
function swapScript(script: Element, text: string, scripts: string[]): void {
  const attributes = Array.from(script.attributes)
    .filter((attr) => attr.name !== 'src')
    .map((attr) => ` ${attr.name}="${escapeMarkup(attr.value)}"`)
    .join('')
  scripts.push(`<script${attributes}>${text}</script>`)
  script.replaceWith(script.ownerDocument.createComment(`${SCRIPT_MARK}${scripts.length - 1}`))
}

const withScripts = (html: string, scripts: string[]) =>
  html.replace(SCRIPT_MARKS, (_, index: string) => scripts[Number(index)]!)

const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]*))\s*\)/gi

/** Self-contained pages from the export's files (`exportHtmlFiles`). */
function inlinedExport(files: ExportFiles, pages: string[], download: boolean): PresentedExport {
  const dataUrls = new Map<string, string>()
  const sheets = new Map<string, string>()
  const blobs = new Map<string, Blob>()

  /** the export file a reference from a file in `dir` names, or null (another site, data, …) */
  const fileOf = (ref: string | null, dir: string): string | null => {
    if (!ref || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(ref)) return null
    let path: string
    try {
      path = normalize(dir + decodeURI(ref.split(/[?#]/)[0]!))
    } catch {
      return null
    }
    return files.has(path) ? path : null
  }
  const dataUrl = (path: string): string => {
    let url = dataUrls.get(path)
    if (url === undefined) {
      const body = files.get(path)!
      const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
      const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
      const type = MIME[ext] ?? 'application/octet-stream'
      // a 3D model stays a data URL, which its viewer reads in memory (the frame connects to nothing)
      if (!download && bytes.length >= BLOB_BYTES && ext !== 'glb') {
        // a big file: a token the frame swaps for a blob URL (`files`)
        url = `gladoffice-file:${blobs.size}:`
        blobs.set(url, new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))
      } else url = `data:${type};base64,${toBase64(bytes)}`
      dataUrls.set(path, url)
    }
    return url
  }
  /** CSS with every `url()` that names an export file made a data URL */
  const inlineCss = (css: string, dir: string): string =>
    css.replace(CSS_URL, (whole, a?: string, b?: string, c?: string) => {
      const path = fileOf(a ?? b ?? c ?? '', dir)
      return path ? `url("${dataUrl(path)}")` : whole
    })
  const sheet = (path: string): string => {
    let css = sheets.get(path)
    if (css === undefined) {
      const body = files.get(path)
      const text = typeof body === 'string' ? body : new TextDecoder().decode(body)
      // the text goes inside a <style> element
      css = inlineCss(text, path.slice(0, path.lastIndexOf('/') + 1)).replace(
        /<\/style/gi,
        '<\\/style',
      )
      sheets.set(path, css)
    }
    return css
  }

  return {
    pages,
    files: blobs,
    page(file, anchor) {
      const html = pages.includes(file) ? files.get(file) : undefined
      if (typeof html !== 'string') return null
      const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
      if (anchor) doc.documentElement.setAttribute('data-anchor', anchor)
      // its runtime starts the first view's entrances when Present shows it (website-app.md, Reveal)
      if (!download) doc.documentElement.setAttribute('data-present', '')
      for (const style of Array.from(doc.querySelectorAll('style')))
        style.textContent = inlineCss(style.textContent ?? '', '')
      for (const el of Array.from(doc.querySelectorAll<HTMLElement>('[style]'))) {
        const css = el.getAttribute('style')!
        if (/url\(/i.test(css)) el.setAttribute('style', inlineCss(css, ''))
      }
      for (const link of Array.from(doc.querySelectorAll('link[rel~="stylesheet"]'))) {
        const path = fileOf(link.getAttribute('href'), '')
        // a stylesheet the export does not have would not load in the frame either
        if (!path) {
          link.remove()
          continue
        }
        const style = doc.createElement('style')
        style.textContent = sheet(path)
        link.replaceWith(style)
      }
      for (const [selector, attr] of [
        ['img[src], video[src], audio[src], source[src]', 'src'],
        ['video[poster]', 'poster'],
        // a live 3D model's file (model3d/site/viewer.ts reads it in memory)
        ['[data-model3d-src]', 'data-model3d-src'],
      ] as const)
        for (const el of Array.from(doc.querySelectorAll(selector))) {
          const path = fileOf(el.getAttribute(attr), '')
          if (path) el.setAttribute(attr, dataUrl(path))
        }
      const scripts: string[] = []
      for (const script of Array.from(doc.querySelectorAll('script'))) {
        // a runtime the folder keeps in js/ (a fly-through's) comes inline
        const path = fileOf(script.getAttribute('src'), '')
        let text = script.textContent ?? ''
        if (path) {
          const body = files.get(path)!
          text = typeof body === 'string' ? body : new TextDecoder().decode(body)
        }
        // a data script names export files by their paths (a fly-through's stills): their data
        if (script.type === 'application/json')
          text = text.replace(/"([\w./-]+)"/g, (whole, ref: string) => {
            const file = fileOf(ref, '')
            return file && !file.endsWith('.html') ? JSON.stringify(dataUrl(file)) : whole
          })
        // Slide sounds live in the runtime's JSON map rather than in media elements.
        if (download)
          for (const path of files.keys())
            if (path.startsWith('sounds/'))
              text = text.replaceAll(JSON.stringify(path), JSON.stringify(dataUrl(path)))
        if (!path && text === script.textContent) continue
        swapScript(script, text, scripts)
      }
      // Present's own light/dark button stands in for the page's toggle (editors.md, Controls)
      if (!download)
        for (const toggle of Array.from(doc.querySelectorAll('[data-scheme-toggle]')))
          toggle.remove()
      // an embed loads nothing here: its placeholder, linked to its address
      for (const frame of download
        ? []
        : Array.from(doc.querySelectorAll('.artboard-embed-frame'))) {
        const box = frame.closest<HTMLElement>('[data-el-id]')
        const px = (v: string | undefined) => parseFloat(v ?? '') || 0
        frame.outerHTML = trustedHtml(
          presentEmbed(frame, px(box?.style.width), px(box?.style.height)),
        )
      }
      return withScripts(`<!doctype html>\n${doc.documentElement.outerHTML}`, scripts)
    },
  }
}

/** Present limits large inline payloads and shows placeholders for remote embeds. */
export function presentedExport(files: ExportFiles, pages: string[]): PresentedExport {
  return inlinedExport(files, pages, false)
}

/** A downloadable document: Present's inlining, without its frame-only restrictions. */
export function singleHtmlFile(files: ExportFiles, pageFiles: string[]): string {
  const pages = [...new Set(pageFiles)]
  const inline = inlinedExport(files, pages, true)
  if (pages.length === 1) return inline.page(pages[0]!)!
  const docs = pages.map((file) =>
    new DOMParser().parseFromString(trustedHtml(inline.page(file)!), 'text/html'),
  )
  const output = docs[0]!.cloneNode(true) as Document
  const covered = docs
    .map((doc) => doc.querySelector<HTMLMetaElement>('meta[name="viewport"]')!)
    .find((meta) => meta.content.includes('viewport-fit=cover'))
  if (covered)
    output.querySelector<HTMLMetaElement>('meta[name="viewport"]')!.content = covered.content
  output.body.replaceChildren()
  output.head.querySelectorAll('style,script').forEach((el) => el.remove())
  const reset = [...docs[0]!.head.querySelectorAll('style')].find((style) =>
    style.textContent?.includes('*{box-sizing:border-box}'),
  )
  if (reset) output.head.appendChild(reset.cloneNode(true))
  const roots = pages.map((_, i) => `html-page-${i + 1}`)
  const ids = docs.map(
    (doc, i) =>
      new Map(
        [...doc.querySelectorAll<HTMLElement>('[id]')].map((el) => [
          el.id,
          `s-${roots[i]}-${el.id}`,
        ]),
      ),
  )
  const shared = new Set<string>()
  const scripts: string[] = []
  for (const [i, doc] of docs.entries()) {
    const root = output.createElement('section')
    root.id = roots[i]!
    root.setAttribute('data-html-page', '')
    for (const attr of doc.body.attributes) root.setAttribute(attr.name, attr.value)
    const cssIds = (text: string) =>
      text.replace(/#([\w:-]+)/g, (whole, id: string) =>
        ids[i]!.has(id) ? `#${ids[i]!.get(id)}` : whole,
      )
    for (const style of doc.querySelectorAll('style')) {
      let css = style.textContent ?? ''
      if (css.includes('@font-face')) {
        if (!shared.has(css)) {
          shared.add(css)
          output.head.appendChild(style.cloneNode(true))
        }
        style.remove()
        continue
      }
      // Native CSS scopes keep each page's media queries and layout independent.
      css = cssIds(css).replace(/:root|(?<![\w-])(?:html|body)(?=[\s,.#:[>{])/g, ':scope')
      style.textContent = `@scope (#${roots[i]}) {\n${css}\n}`
      root.appendChild(style)
    }
    for (const script of [...doc.head.querySelectorAll('script')]) {
      const source = script.textContent ?? ''
      if (!shared.has(source)) {
        shared.add(source)
        output.head.appendChild(script.cloneNode(true))
      }
    }
    for (const el of doc.body.querySelectorAll<HTMLElement>('*')) {
      if (el.id) el.id = ids[i]!.get(el.id)!
      for (const attr of [...el.attributes]) {
        if (attr.name === 'style' || attr.value.includes('url(#'))
          el.setAttribute(attr.name, cssIds(attr.value))
        if (
          attr.name === 'for' ||
          attr.name === 'form' ||
          attr.name === 'aria-controls' ||
          attr.name === 'aria-labelledby'
        )
          el.setAttribute(
            attr.name,
            attr.value
              .split(' ')
              .map((id) => ids[i]!.get(id) ?? id)
              .join(' '),
          )
        if (attr.name !== 'href' && attr.name !== 'xlink:href' && attr.name !== 'data-href')
          continue
        const match = /^([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/.exec(attr.value)
        if (!match || /^[a-z][a-z0-9+.-]*:|^\//i.test(attr.value)) continue
        const target = match[1] ? pages.indexOf(match[1]) : i
        if (target < 0) continue
        const anchor = match[3] && ids[target]!.get(match[3])
        el.setAttribute(attr.name, `#${anchor || roots[target]}`)
        if (match[2]) el.setAttribute('data-arrive', match[2])
      }
    }
    // a data script (a fly-through's JSON) must still parse, and a script with a src runs that file
    for (const script of doc.body.querySelectorAll('script'))
      if (
        ['', 'text/javascript', 'module'].includes(script.type.trim().toLowerCase()) &&
        !script.hasAttribute('src')
      )
        swapScript(script, `(function(){\n${script.textContent}\n})();`, scripts)
    root.append(...doc.body.childNodes)
    output.body.appendChild(root)
  }
  // Theme variables are scoped per page; the existing toggle still controls the whole site.
  if (output.querySelector('[data-scheme-toggle]')) {
    scripts.push(
      `<script>(function(){var r=document.documentElement;function sync(){document.querySelectorAll('[data-html-page]').forEach(function(p){var t=r.getAttribute('data-theme');if(t)p.setAttribute('data-theme',t);else p.removeAttribute('data-theme')})}sync();new MutationObserver(sync).observe(r,{attributes:true,attributeFilter:['data-theme']})})();</script>`,
    )
    output.body.append(output.createComment(`${SCRIPT_MARK}${scripts.length - 1}`))
  }
  return withScripts(`<!doctype html>\n${output.documentElement.outerHTML}`, scripts)
}

/** Present's pages for a website or an app: the HTML export, built as for the zip. */
export async function buildPresentedExport(
  doc: ArtboardDocument,
  kind: 'site' | 'app',
  uiLang?: string,
  /** both colour schemes (docs/spec/editors.md, Light and dark colours) */
  scheme?: ColorScheme | null,
): Promise<PresentedExport> {
  if (kind === 'site') doc = await exportedSite(doc, uiLang)
  const files = await playedHtmlFiles(doc, kind, { uiLang, ...(scheme ? { scheme } : {}) })
  return presentedExport(files, htmlPageFiles(doc, kind))
}

/**
 * A presented app screen that arrives by a link's query (docs/spec/motion.md, 9.12): the
 * frame loads no URL, so the page carries the query as `data-arrive` for its runtime.
 */
export function arriving(html: string, query: string): string {
  const q = query.replace(/^\?/, '')
  if (!q || !/^[\w=&,.%-]+$/.test(q)) return html
  return html.replace(/<html\b/i, `<html data-arrive="${q.replace(/&/g, '&amp;')}"`)
}
