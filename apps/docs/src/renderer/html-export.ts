// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/** Standalone HTML export: live editor DOM re-emitted with computed styles inlined, no app CSS needed. */
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { readImageBytes } from '../web/image-bytes'
import { builtInStyleId, type StyleMap } from './style-gallery'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { mergeFieldName } from '@gladoffice/docx-engine'
import { isCodeStyle } from '@gladoffice/docs-core/code-paragraph'
import { shownHeadingLevel } from '@gladoffice/docs-core/editor/headings'
import { cropImageDataUrl } from '@gladoffice/docs-core/editor/image-actions'
import { linkedHtml, notesHtml, type ExportNote } from '@gladoffice/docs-core/export-content'
import { COVER_END_HTML } from '@gladoffice/docs-core/book-export'
import { hasWords, isWritten, type LeftOut } from './page-words'

/** The same serialized document and resources, inline or laid out as a website folder. */
export async function htmlExportFiles(
  html: string,
  fontCss: string,
  format: 'single' | 'folder',
): Promise<Map<string, string | Uint8Array>> {
  const { stripPicturesIn } = await import('@gladoffice/ooxml-repair/picture')
  const doc = new DOMParser().parseFromString(trustedHtml(stripPicturesIn(html)), 'text/html')
  const files = new Map<string, string | Uint8Array>()
  const paths = new Map<string, string>()
  const image = async (src: string): Promise<string> => {
    let path = paths.get(src)
    if (!path) {
      const { bytes, mime } = await readImageBytes(src)
      const ext = mime === 'image/svg+xml' ? 'svg' : mime === 'image/jpeg' ? 'jpg' : mime.slice(6)
      path =
        format === 'single'
          ? `data:${mime};base64,${toBase64(bytes)}`
          : `assets/${paths.size + 1}.${ext}`
      if (format === 'folder') files.set(path, bytes)
      paths.set(src, path)
    }
    return path
  }
  for (const [selector, attribute] of [
    ['img[src]', 'src'],
    ['image[href]', 'href'],
    ['image[xlink\\:href]', 'xlink:href'],
  ] as const)
    for (const img of doc.querySelectorAll(selector))
      img.setAttribute(attribute, await image(img.getAttribute(attribute)!))
  for (const el of doc.querySelectorAll('[style]')) {
    let css = el.getAttribute('style')!
    for (const match of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]*))\s*\)/gi)) {
      const src = match[1] ?? match[2] ?? match[3] ?? ''
      if (src && !src.startsWith('#')) css = css.replace(match[0], `url("${await image(src)}")`)
    }
    el.setAttribute('style', css)
  }
  if (format === 'single') {
    if (fontCss) {
      const style = doc.createElement('style')
      style.textContent = fontCss.replace(/<\/style/gi, '<\\/style')
      doc.head.appendChild(style)
    }
  } else {
    let count = 0
    const fonts = new Map<string, string>()
    const css = fontCss.replace(
      /url\(\s*(["']?)(data:([^;,]+);base64,([^)'"\s]+))\1\s*\)/g,
      (_whole, _quote: string, url: string, mime: string, base64: string) => {
        let path = fonts.get(url)
        if (!path) {
          const ext =
            mime === 'font/woff'
              ? 'woff'
              : mime === 'font/ttf'
                ? 'ttf'
                : mime === 'font/otf'
                  ? 'otf'
                  : 'woff2'
          path = `fonts/${++count}.${ext}`
          files.set(path, fromBase64(base64))
          fonts.set(url, path)
        }
        return `url("../${path}")`
      },
    )
    let baseCss = [...doc.querySelectorAll('style')]
      .map((style) => style.textContent ?? '')
      .join('\n')
    const pageCss = baseCss.match(/\.doc\{[^}]*\}/)?.[0] ?? ''
    const printCss = baseCss.match(/@media print\{\.doc\{[^}]*\}\}/)?.[0] ?? ''
    const width = /max-width:([^;]+)/.exec(pageCss)?.[1] ?? '8.5in'
    baseCss = baseCss.replace(pageCss, '').replace(printCss, '')
    doc.querySelectorAll('style').forEach((style) => style.remove())
    files.set('css/site.css', `${baseCss}\n${css}`)
    files.set(
      'css/index.css',
      `${pageCss.replace(/max-width:[^;]+/, 'max-width:var(--document-width)')}\n${printCss}`,
    )
    files.set('tokens.css', `:root{--document-width:${width};color-scheme:light}\n`)
    files.set('js/site.js', '')
    for (const href of ['tokens.css', 'css/site.css', 'css/index.css']) {
      const link = doc.createElement('link')
      link.rel = 'stylesheet'
      link.href = href
      doc.head.appendChild(link)
    }
  }
  files.set('index.html', `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`)
  return files
}

const UNWRAP_CLASSES = new Set([
  'doc-comment',
  'doc-comment-resolved',
  'comment-pending',
  'doc-ins',
  'has-rpr-change',
  'doc-inactive-selection',
  'doc-comment-flash',
  // Toggle Field Codes: the export has the result, not the code
  'doc-field-result-hidden',
  // a stop without width fits the lines of our page only
  'doc-cjkhang',
])

const KEEP_ATTRS = ['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'dir', 'lang', 'target']

const INHERITED = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'font-feature-settings',
  'color',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-align-last',
  'text-indent',
  'text-transform',
  'text-shadow',
  'text-emphasis-style',
  'text-emphasis-position',
  'direction',
  'white-space',
  'word-break',
  'overflow-wrap',
  'line-break',
  'tab-size',
  'writing-mode',
  'list-style-type',
  'list-style-position',
  'border-collapse',
  'border-spacing',
] as const

const INITIAL: Record<string, string> = {
  'font-weight': '400',
  'font-style': 'normal',
  'font-variant': 'normal',
  'font-feature-settings': 'normal',
  'letter-spacing': 'normal',
  'word-spacing': '0px',
  'text-align': 'start',
  'text-align-last': 'auto',
  'text-indent': '0px',
  'text-transform': 'none',
  'text-shadow': 'none',
  'text-emphasis-style': 'none',
  'text-emphasis-position': 'over',
  direction: 'ltr',
  'white-space': 'normal',
  'word-break': 'normal',
  'overflow-wrap': 'normal',
  'line-break': 'auto',
  'tab-size': '8',
  'writing-mode': 'horizontal-tb',
  'list-style-type': 'disc',
  'list-style-position': 'outside',
  'border-collapse': 'separate',
  'border-spacing': '0px',
}

const BIDI_KEEP = new Set(['bidi-override', 'isolate-override', 'plaintext', 'embed'])

const INTERNAL_FONTS = /,\s*"(?:[A-Za-z ]+ GO|GladOffice [A-Za-z ]+)"/g

/** tab leaders are an absolutely positioned glyph run clipped to the tab
 *  advance on screen; inline styles cannot clip a pseudo, so export a border */
const LEADER_BORDER: Record<string, string> = {
  'doc-tab-leader-dot': 'dotted',
  'doc-tab-leader-middleDot': 'dotted',
  'doc-tab-leader-hyphen': 'dashed',
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const

const TAG_DISPLAY: Record<string, string> = {
  div: 'block',
  p: 'block',
  h1: 'block',
  h2: 'block',
  h3: 'block',
  h4: 'block',
  h5: 'block',
  h6: 'block',
  ul: 'block',
  ol: 'block',
  li: 'list-item',
  table: 'table',
  caption: 'table-caption',
  colgroup: 'table-column-group',
  col: 'table-column',
  thead: 'table-header-group',
  tbody: 'table-row-group',
  tfoot: 'table-footer-group',
  tr: 'table-row',
  td: 'table-cell',
  th: 'table-cell',
  blockquote: 'block',
  pre: 'block',
  span: 'inline',
  cite: 'inline',
  a: 'inline',
  img: 'inline',
  br: 'inline',
  strong: 'inline',
  em: 'inline',
  u: 'inline',
  s: 'inline',
  sub: 'inline',
  sup: 'inline',
  code: 'inline',
  ruby: 'ruby',
  rt: 'ruby-text',
  math: 'inline',
  svg: 'inline',
}

const PASSTHROUGH_TAGS = new Set(['svg', 'math'])

const VOID_TAGS = new Set(['br', 'img', 'hr', 'col'])

const isZero = (v: string) => v === '0px' || v === '0' || v === ''
const isTransparent = (v: string) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent' || v === ''

const hasClass = (el: Element, set: Set<string>): boolean =>
  [...el.classList].some((name) => set.has(name))

/** fromCodePoint throws on values > 0x10FFFF and lone surrogates: fall back to U+FFFD. */
function codePointOrReplacement(code: number): string {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return '�'
  if (code >= 0xd800 && code <= 0xdfff) return '�'
  return String.fromCodePoint(code)
}

export function resolveContent(content: string, el: Element): string {
  if (!content || content === 'none' || content === 'normal') return ''
  let out = ''
  const re =
    /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|attr\(\s*([\w-]+)\s*\)|counter\(\s*([\w-]+)[^)]*\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    if (m[1] !== undefined || m[2] !== undefined) {
      out += (m[1] ?? m[2]).replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex: string) =>
        // CSS escapes allow 6 hex digits but Unicode stops at 0x10FFFF:
        // out-of-range values (and lone surrogates) would throw RangeError
        // and abort the whole export, so emit the replacement character.
        codePointOrReplacement(parseInt(hex, 16)),
      )
    } else if (m[3]) {
      out += el.getAttribute(m[3]) ?? ''
    } else if (m[4]) {
      out += String(orderedIndex(el))
    }
  }
  return out
}

function orderedIndex(el: Element): number {
  let n = 1
  let prev = el.previousElementSibling
  while (prev && prev.classList.contains('doc-li-ordered')) {
    n++
    prev = prev.previousElementSibling
  }
  return n
}

/** Word's built-in styles HTML has an element (or a plain class) for (docs/spec/docs-built-in-styles.md) */
const STYLE_ELEMENTS: Record<string, { from: string; tag: string; className?: string }> = {
  Quote: { from: 'p', tag: 'blockquote' },
  IntenseQuote: { from: 'p', tag: 'blockquote' },
  HTMLPreformatted: { from: 'p', tag: 'pre' },
  Title: { from: 'p', tag: 'p', className: 'title' },
  Subtitle: { from: 'p', tag: 'p', className: 'subtitle' },
  Caption: { from: 'p', tag: 'p', className: 'caption' },
  Emphasis: { from: 'span', tag: 'em' },
  SubtleEmphasis: { from: 'span', tag: 'em' },
  IntenseEmphasis: { from: 'span', tag: 'em' },
  Strong: { from: 'span', tag: 'strong' },
  HTMLCode: { from: 'span', tag: 'code' },
  BookTitle: { from: 'span', tag: 'cite' },
}

function emitTag(el: Element, cs: CSSStyleDeclaration): string {
  const tag = el.tagName.toLowerCase()
  if (tag === 'td' && el.parentElement?.dataset.repeatHeader === '1') return 'th'
  if (tag in TAG_DISPLAY) return tag
  const d = cs.display
  return d.startsWith('inline') || d === 'contents' ? 'span' : 'div'
}

function borderDecl(cs: CSSStyleDeclaration, side: string): string | null {
  const w = cs.getPropertyValue(`border-${side}-width`)
  const st = cs.getPropertyValue(`border-${side}-style`)
  if (isZero(w) || st === 'none' || st === 'hidden') return null
  return `border-${side}:${w} ${st} ${cs.getPropertyValue(`border-${side}-color`)}`
}

interface StyleOpts {
  parent: CSSStyleDeclaration | null
  tag: string
  authoredWidth: boolean
  authoredHeight: boolean
  skipBorders: boolean
  positioned: boolean
}

function styleDecls(cs: CSSStyleDeclaration, o: StyleOpts): string[] {
  const out: string[] = []
  for (const p of INHERITED) {
    let v = cs.getPropertyValue(p)
    if (!v) continue
    if (o.parent ? o.parent.getPropertyValue(p) === v : INITIAL[p] === v) continue
    if (p === 'font-family') v = v.replace(INTERNAL_FONTS, '')
    out.push(`${p}:${v}`)
  }
  if (o.tag === 'th') {
    // A browser centres and bolds headers even when the source cell inherits both properties.
    if (cs.fontWeight === o.parent?.fontWeight) out.push('font-weight:inherit')
    if (cs.textAlign === o.parent?.textAlign) out.push('text-align:inherit')
  }
  const bidi = cs.unicodeBidi
  if (BIDI_KEEP.has(bidi) && o.parent?.unicodeBidi !== bidi) out.push(`unicode-bidi:${bidi}`)
  const display = cs.display
  const defaultDisplay = TAG_DISPLAY[o.tag] ?? 'block'
  if (o.positioned) {
    if (display !== 'block') out.push('display:block')
  } else if (display !== defaultDisplay && display !== 'none') {
    out.push(`display:${display}`)
  }
  const margins = SIDES.map((s) => cs.getPropertyValue(`margin-${s}`))
  if (margins.some((m) => !isZero(m))) out.push(`margin:${margins.join(' ')}`)
  const pads = SIDES.map((s) => cs.getPropertyValue(`padding-${s}`))
  if (pads.some((m) => !isZero(m))) out.push(`padding:${pads.join(' ')}`)
  if (!o.skipBorders) {
    for (const s of SIDES) {
      const b = borderDecl(cs, s)
      if (b) out.push(b)
    }
    const radius = cs.borderRadius
    if (radius && !isZero(radius)) out.push(`border-radius:${radius}`)
  }
  if (!isTransparent(cs.backgroundColor)) out.push(`background-color:${cs.backgroundColor}`)
  if (cs.backgroundImage && cs.backgroundImage !== 'none') {
    out.push(`background-image:${cs.backgroundImage}`)
    out.push(`background-size:${cs.backgroundSize}`)
    out.push(`background-position:${cs.backgroundPosition}`)
    out.push(`background-repeat:${cs.backgroundRepeat}`)
  }
  const deco = cs.textDecorationLine
  if (deco && deco !== 'none') {
    out.push(`text-decoration:${deco} ${cs.textDecorationStyle} ${cs.textDecorationColor}`)
  }
  if (cs.verticalAlign && cs.verticalAlign !== 'baseline')
    out.push(`vertical-align:${cs.verticalAlign}`)
  const sized =
    o.tag === 'img' ||
    o.tag === 'svg' ||
    o.tag === 'table' ||
    o.tag === 'td' ||
    o.tag === 'th' ||
    display === 'inline-block' ||
    o.positioned
  if (o.tag !== 'img') {
    if ((sized || o.authoredWidth) && cs.width && cs.width !== 'auto') out.push(`width:${cs.width}`)
    if ((o.tag === 'svg' || o.authoredHeight) && cs.height && cs.height !== 'auto') {
      out.push(`height:${cs.height}`)
    }
  }
  if (cs.minWidth && !isZero(cs.minWidth) && cs.minWidth !== 'auto')
    out.push(`min-width:${cs.minWidth}`)
  if (cs.maxWidth && cs.maxWidth !== 'none') out.push(`max-width:${cs.maxWidth}`)
  if (cs.float && cs.float !== 'none') out.push(`float:${cs.float}`)
  if (cs.clear && cs.clear !== 'none') out.push(`clear:${cs.clear}`)
  if (cs.transform && cs.transform !== 'none' && cs.transform !== 'matrix(1, 0, 0, 1, 0, 0)') {
    out.push(`transform:${cs.transform}`)
  }
  if (Number(cs.opacity) && cs.opacity !== '1') out.push(`opacity:${cs.opacity}`)
  if (cs.columnCount && cs.columnCount !== 'auto') {
    out.push(`column-count:${cs.columnCount}`)
    out.push(`column-gap:${cs.columnGap}`)
  }
  if (cs.breakBefore === 'page' || cs.breakBefore === 'always') out.push('page-break-before:always')
  if (cs.breakAfter === 'page' || cs.breakAfter === 'always') out.push('page-break-after:always')
  if (cs.boxSizing === 'border-box' && (sized || o.authoredWidth)) out.push('box-sizing:border-box')
  return out.map((d) =>
    d.replace(/(-?\d+\.\d{3,})px/g, (_, n: string) => `${parseFloat(Number(n).toFixed(2))}px`),
  )
}

interface HtmlExportOptions {
  title: string
  lang?: string
  /** the language's direction; the content keeps the editor's own layout direction */
  dir?: 'ltr' | 'rtl'
  textWidthPx?: number
  /** the document's styles, to recognize Word's built-ins under localized ids */
  styles?: StyleMap
  leftOut?: LeftOut
  /** the notes to list */
  notes?: Pick<ExportNote, 'kind' | 'id' | 'label' | 'text'>[]
  /** the bookmarks links lead to that the page does not have, by `data-idx` */
  targets?: Map<string, string[]>
  /** Word's merge fields as `{{code}}`, for the preview of a mail merge */
  mergeFields?: boolean
}

type ContentOptions = Pick<
  HtmlExportOptions,
  'styles' | 'leftOut' | 'notes' | 'targets' | 'mergeFields'
>

const SCREEN_ONLY_CLASSES = [
  'page-dark',
  'show-marks',
  'workspace-dark',
  'rev-display-original',
  'view-outline',
]

export const buildStandaloneHtml = (root: HTMLElement, opts: HtmlExportOptions): string =>
  asExported(root, () => serializeDocument(root, opts))

/**
 * The same content for an e-book, its blocks at the top level (chapters split at Heading 1):
 * sizes relative to the text, and no face, line height or width, which the reader's app sets.
 */
export const buildBookHtml = (
  root: HTMLElement,
  opts: ContentOptions & {
    /** the cover page's last block, after which `COVER_END_HTML` stands */
    coverEnd?: Node | null
  },
): string => asExported(root, () => serializeContent(root, opts, true, opts.coverEnd))

/** Screen-only ancestor classes (dark page, marks) are lifted during the synchronous walk so every theme exports the same file. */
function asExported(root: HTMLElement, write: () => string): string {
  const restore: Array<() => void> = []
  for (let el: HTMLElement | null = root; el; el = el.parentElement) {
    for (const c of SCREEN_ONLY_CLASSES) {
      if (el.classList.contains(c)) {
        const target = el
        target.classList.remove(c)
        restore.push(() => target.classList.add(c))
      }
    }
  }
  try {
    return write()
  } finally {
    for (const r of restore) r()
  }
}

/** what one walk through the page carries along */
interface Walk {
  win: Window
  root: HTMLElement
  styleElement: StyleElement
  book: boolean
  leftOut: LeftOut
  notes: NonNullable<HtmlExportOptions['notes']>
  targets: Map<string, string[]>
  mergeFields?: boolean
  /** the notes whose marks were written, by anchor */
  marked: Set<string>
  /** the bookmarks written */
  ids: Set<string>
}

const anchorOf = ({ kind, id }: { kind?: string; id?: string }) => `${kind}-${id}`

/** The page's blocks, then the notes. */
function serializeContent(
  root: HTMLElement,
  opts: ContentOptions,
  book: boolean,
  coverEnd?: Node | null,
): string {
  const win = root.ownerDocument.defaultView
  if (!win) return ''
  const styleElement = (el: Element) => {
    const style = el.getAttribute('data-style')
    const code = isCodeStyle(style, opts.styles)
    const id = code ? 'HTMLPreformatted' : builtInStyleId(style, opts.styles)
    const element = id ? STYLE_ELEMENTS[id] : undefined
    return element && element.from === el.tagName.toLowerCase() ? element : undefined
  }
  const { leftOut = new Map(), notes = [], targets = new Map() } = opts
  const { mergeFields } = opts
  const page = { win, root, styleElement, book, leftOut, notes, targets, mergeFields }
  const walk: Walk = { ...page, marked: new Set(), ids: new Set() }
  const body: string[] = []
  const rootCs = win.getComputedStyle(root)
  for (const child of Array.from(root.childNodes)) {
    serializeNode(child, rootCs, body, walk)
    if (child === coverEnd) body.push(COVER_END_HTML)
  }
  return body.join('') + notesHtml(notes.map((note) => ({ ...note, anchor: anchorOf(note) })))
}

function serializeDocument(root: HTMLElement, opts: HtmlExportOptions): string {
  const win = root.ownerDocument.defaultView
  if (!win) return ''
  const rootCs = win.getComputedStyle(root)
  const rootDecls = styleDecls(rootCs, {
    parent: null,
    tag: 'div',
    authoredWidth: false,
    authoredHeight: false,
    skipBorders: true,
    positioned: false,
  }).filter((d) => !/^(margin|padding|width|max-width|min-width|box-sizing|background)/.test(d))
  const width =
    opts.textWidthPx && opts.textWidthPx > 0 ? `${Math.round(opts.textWidthPx)}px` : '8.5in'
  const lang = opts.lang ? ` lang="${escapeMarkup(opts.lang)}"` : ''
  const rtl = rootCs.direction === 'rtl'
  const dir = rtl || opts.dir === 'rtl' ? ' dir="rtl"' : ''
  // a right-to-left language laid out left to right in the editor stays so
  const docDir = !rtl && opts.dir === 'rtl' ? ' dir="ltr"' : ''
  return (
    `<!DOCTYPE html>\n<html${lang}${dir}>\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${escapeMarkup(opts.title)}</title>\n` +
    `<style>\nbody{margin:0;background:#fff}\n` +
    `p,h1,h2,h3,h4,h5,h6,ul,ol,li,table,td,th,div,span,blockquote,pre{margin:0;padding:0}\n` +
    `pre,code{font:inherit;white-space:inherit}\nem,cite{font-style:inherit}\nstrong{font-weight:inherit}\n` +
    `h1,h2,h3,h4,h5,h6{font-size:inherit;font-weight:inherit}\n` +
    `ul,ol{list-style:none}\na{color:inherit;text-decoration:inherit}\n` +
    `sub,sup{font-size:inherit;line-height:inherit;vertical-align:baseline}\n` +
    `.doc{max-width:${width};margin:0 auto;padding:48px 40px;box-sizing:content-box}\n` +
    `img{max-width:100%;height:auto}\ntable{border-collapse:collapse;border-spacing:0}\n` +
    `@media print{.doc{max-width:none;padding:0}}\n</style>\n</head>\n<body>\n` +
    `<div class="doc"${docDir} style="${escapeMarkup(rootDecls.join(';'))}">${serializeContent(root, opts, false)}</div>\n</body>\n</html>\n`
  )
}

type StyleElement = (el: Element) => (typeof STYLE_ELEMENTS)[string] | undefined

/** A note mark's note, none when the document has no such note. */
function markedNote(el: HTMLElement, walk: Walk) {
  const { noteRef: id, noteKind: kind } = el.dataset
  if (id === undefined) return null
  const anchor = anchorOf({ kind, id })
  const note = walk.notes.find((each) => anchorOf(each) === anchor)
  if (!note) return null
  const first = !walk.marked.has(anchor)
  walk.marked.add(anchor)
  // a caption's mark is drawn without its number
  const label = escapeMarkup(note.label)
  return { anchor, first, shown: el.textContent ? label : `<sup>${label}</sup>` }
}

// a book's direction is its dir attribute: EPUB allows no CSS direction
const BOOK_LEAVES_OUT =
  /^(font-family|line-height|width|height|min-width|max-width|box-sizing|column-count|column-gap|white-space|direction|unicode-bidi):/

/** px: a cover's title set far down its page would be alone on a phone's */
const BOOK_SPACE = 96

/** An element's declarations for an e-book (`buildBookHtml`). */
function bookDecls(decls: string[], parentCs: CSSStyleDeclaration, onPage = false): string[] {
  const parentSize = parseFloat(parentCs.fontSize)
  // a drawn list number hangs before its text only at its own width
  const number = decls.includes('display:inline-block')
  // the writing direction and place of a vertical block on its page: the book's own instead
  const upright = onPage && decls.includes('writing-mode:vertical-rl')
  return decls
    .filter(
      (decl) =>
        (number && decl.startsWith('min-width:')) ||
        !(BOOK_LEAVES_OUT.test(decl) || (upright && /^(writing-mode|transform):/.test(decl))),
    )
    .map((decl) => {
      const px = /^font-size:([\d.]+)px$/.exec(decl)
      if (px && parentSize > 0)
        return `font-size:${parseFloat((Number(px[1]) / parentSize).toFixed(3))}em`
      const margin = /^margin:([-\d.]+)px (\S+) ([-\d.]+)px (\S+)$/.exec(decl)
      if (!margin) return decl
      const space = (value: string) => (upright ? 0 : Math.min(Number(value), BOOK_SPACE))
      return `margin:${space(margin[1]!)}px ${margin[2]} ${space(margin[3]!)}px ${margin[4]}`
    })
}

/** A merge field's code in the place of its result's first text, else the text. */
function shownText(node: Node, mergeFields = false): string {
  const field = mergeFields && node.parentElement?.closest<HTMLElement>('[data-instr-field]')
  const code = field && field.dataset.instrField!.trim()
  if (!field || !code || mergeFieldName(code) === null) return node.nodeValue ?? ''
  const first = field.ownerDocument.createTreeWalker(field, NodeFilter.SHOW_TEXT).nextNode()
  return node === first ? `{{${code}}}` : ''
}

/** A picture's data without what its crop hides, which the reader of the file must not get; null
 * when it cannot be cut. */
function shownPicture(img: HTMLImageElement): string | null {
  const inset = /object-view-box:\s*inset\(([^)]+)\)/.exec(img.getAttribute('style') ?? '')
  const frame = cropFrame(img)
  let crop: Parameters<typeof cropImageDataUrl>[1]
  if (inset) {
    const sides = inset[1]!.trim().split(/\s+/)
    const [t = 0, r = t, b = t, l = r] = sides.map((side) => parseFloat(side) / 100)
    crop = { l, t, r: 1 - r, b: 1 - b }
  } else if (frame) {
    const [x, y, w, h] = [img.style.left, img.style.top, img.style.width, img.style.height].map(
      parseFloat,
    ) as [number, number, number, number]
    const part = (at: number) => Math.min(1, Math.max(0, at))
    const { width, height } = frame
    crop = { l: part(-x / w), t: part(-y / h), r: part((width - x) / w), b: part((height - y) / h) }
  } else return img.getAttribute('src')
  try {
    return img.naturalWidth > 0 ? cropImageDataUrl(img, crop, img.src) : null
  } catch {
    return null
  }
}

/** the size of the window a picture with a paragraph of its own is cropped by */
function cropFrame(img: HTMLElement): { width: number; height: number } | null {
  const style = img.closest<HTMLElement>('.doc-img-crop-viewport')?.parentElement?.style
  return style ? { width: parseFloat(style.width), height: parseFloat(style.height) } : null
}

function serializeNode(node: Node, parentCs: CSSStyleDeclaration, out: string[], walk: Walk): void {
  const { win, styleElement } = walk
  if (!isWritten(node, walk.leftOut)) return
  const first = walk.leftOut.get(node) ?? []
  const joined = first.filter((each) => each instanceof HTMLElement)
  for (const line of first) if (typeof line === 'string') out.push(`<p>${escapeMarkup(line)}</p>`)
  if (node.nodeType === Node.TEXT_NODE) {
    out.push(escapeMarkup(shownText(node, walk.mergeFields)))
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return
  const el = node as HTMLElement
  const cs = win.getComputedStyle(el)
  // a view may hide text (Outline, Toggle Field Codes) that the document has
  const unseen = cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0'
  if (unseen && !hasWords(el, walk.leftOut)) return
  if (hasClass(el, UNWRAP_CLASSES)) {
    // diff children against the wrapper so its inherited review styling (e.g. insertion
    // color) is dropped rather than re-inlined on nested elements
    for (const child of Array.from(el.childNodes)) serializeNode(child, cs, out, walk)
    return
  }
  if (el.classList.contains('doc-toc-dots')) {
    // a run of characters longer than the line, clipped on screen only
    const line = el.textContent ? ';border-bottom:1px dotted currentColor' : ''
    out.push(walk.book ? ' ' : `<span style="flex:1;margin:0 4px${line}"></span>`)
    return
  }
  const rawTag = el.tagName.toLowerCase()
  if (PASSTHROUGH_TAGS.has(rawTag)) {
    const clone = el.cloneNode(true) as Element
    clone.removeAttribute('class')
    const size = [`width:${cs.width}`, `height:${cs.height}`]
    if (cs.verticalAlign !== 'baseline') size.push(`vertical-align:${cs.verticalAlign}`)
    clone.setAttribute('style', size.join(';'))
    // a chart or diagram is said once, by what the user wrote for it
    const drawing = el.closest<HTMLElement>('[data-alt],[data-decorative]')
    if (rawTag === 'svg' && drawing) {
      const { alt } = drawing.dataset
      if (alt && drawing.querySelector('svg') === node) {
        clone.setAttribute('role', 'img')
        clone.setAttribute('aria-label', alt)
      } else clone.setAttribute('aria-hidden', 'true')
    }
    out.push(clone.outerHTML)
    return
  }
  const semantic = styleElement(el)
  const level = shownHeadingLevel(el)
  const tag = level ? `h${level}` : (semantic?.tag ?? emitTag(el, cs))
  const positioned = cs.position === 'absolute' || cs.position === 'fixed'
  let decls = styleDecls(cs, {
    parent: parentCs,
    tag,
    authoredWidth: !!el.style.width,
    authoredHeight: !!el.style.height,
    skipBorders: el.classList.contains('has-ppr-change'),
    positioned,
  })
  if (positioned) {
    const host = el.offsetParent as HTMLElement | null
    const side =
      host && el.offsetLeft + el.offsetWidth / 2 > host.clientWidth / 2 ? 'right' : 'left'
    decls.push(`float:${side}`, 'margin:4px 8px')
  }
  const leader = Object.keys(LEADER_BORDER).find((c) => el.classList.contains(c))
  if (leader) decls.push(`border-bottom:1px ${LEADER_BORDER[leader]} currentColor`)
  let bookDir = ''
  if (walk.book) {
    const own = decls.find((decl) => decl.startsWith('direction:'))?.slice('direction:'.length)
    // the page's own direction, which no wrapper carries in a book
    bookDir = own ?? (el.parentElement === walk.root && parentCs.direction === 'rtl' ? 'rtl' : '')
    decls = bookDecls(decls, parentCs, el.parentElement === walk.root)
    if (tag === 'img') decls.push('max-width:100%', 'height:auto')
  }
  const note = markedNote(el, walk)
  // a mark inside a link has no link of its own: HTML nests none
  const linked = note && !el.closest('a[href]')
  const before = note
    ? (linked ? `<a href="#note-${escapeMarkup(note.anchor)}">` : '') + note.shown
    : leader
      ? ''
      : pseudo(el, cs, '::before', walk)
  const after = note ? linked && '</a>' : pseudo(el, cs, '::after', walk)
  const attrs: string[] = []
  for (const a of KEEP_ATTRS) {
    // other elements' titles are the editor's: jump hints, the author of a tracked row
    if (a === 'title' && tag !== 'a' && tag !== 'img') continue
    const v =
      a === 'src' && tag === 'img' ? shownPicture(el as HTMLImageElement) : el.getAttribute(a)
    if (v !== null && v !== '') attrs.push(` ${a}="${escapeMarkup(v)}"`)
    // without the attribute a screen reader reads the picture's file name or data out
    else if (tag === 'img' && a === 'alt') attrs.push(' alt=""')
  }
  if (tag === 'a' && !el.getAttribute('href')) attrs.length = 0
  if (bookDir && !el.getAttribute('dir')) attrs.push(` dir="${bookDir}"`)
  // an outside link opens in a new tab, so the exported page stays open (owner decision, 2026-12-16)
  if (tag === 'a' && /^https?:/i.test(el.getAttribute('href') ?? '')) {
    const kept = attrs.filter((a) => !a.startsWith(' target='))
    attrs.splice(0, attrs.length, ...kept, ' target="_blank" rel="noopener noreferrer"')
  }
  if (note?.first) attrs.push(` id="ref-${escapeMarkup(note.anchor)}"`)
  if (semantic?.className) attrs.push(` class="${semantic.className}"`)
  if (tag === 'img') {
    const frame = cropFrame(el)
    const w = Math.round(frame?.width ?? parseFloat(cs.width))
    const h = Math.round(frame?.height ?? parseFloat(cs.height))
    if (frame) decls.push(`width:${w}px`, `height:${h}px`)
    if (w > 0 && h > 0) attrs.push(` width="${w}" height="${h}"`)
    // crop windows and diagram fills deliberately overflow their box: keep them unclamped
    const box = el.parentElement?.clientWidth ?? 0
    if (box > 0 && w > box + 1) decls.push('max-width:none')
  }
  const style = decls.length ? ` style="${escapeMarkup(decls.join(';'))}"` : ''
  if (VOID_TAGS.has(tag)) {
    const html = `<${tag}${attrs.join('')}${style}>`
    out.push(
      tag === 'img'
        ? linkedHtml(html, el.closest<HTMLElement>('[data-image-href]')?.dataset.imageHref)
        : html,
    )
    return
  }
  // the bookmarks starting here, for the links to them
  const targets = walk.targets.get(el.dataset.idx ?? '') ?? []
  const inline = targets.length
    ? Array.from(el.querySelectorAll<HTMLElement>('[data-bookmark-names]')).flatMap((span) =>
        span.dataset.bookmarkNames!.split(' '),
      )
    : []
  const names = [
    ...[...joined, el].flatMap((each) => each.dataset.bookmarks?.split(' ') ?? []),
    ...targets.filter((name) => !inline.includes(name)),
  ].filter((name) => !walk.ids.has(name) && walk.ids.add(name))
  const ids = names.map((name) => `<span id="${escapeMarkup(name)}"></span>`).join('')
  // a code block is <pre><code>, as HTML marks one up
  const inner = tag === 'pre' ? 'code' : ''
  const open = `<${tag}${attrs.join('')}${style}>${inner && `<${inner}>`}`
  // a table has no place for them itself
  out.push(tag === 'table' ? ids + open : open + ids)
  if (before) out.push(before)
  for (const paragraph of joined)
    for (const child of Array.from(paragraph.childNodes))
      serializeNode(child, win.getComputedStyle(paragraph), out, walk)
  if (!note) for (const child of Array.from(el.childNodes)) serializeNode(child, cs, out, walk)
  if (after) out.push(after)
  out.push(`${inner && `</${inner}>`}</${tag}>`)
}

function pseudo(
  el: HTMLElement,
  elCs: CSSStyleDeclaration,
  which: '::before' | '::after',
  walk: Walk,
): string {
  const cs = walk.win.getComputedStyle(el, which)
  if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return ''
  // the stylesheet's mark on what it draws of its own, as data-not-exported is an element's
  if (cs.getPropertyValue('--not-exported')) return ''
  const text = resolveContent(cs.content, el)
  if (!text) return ''
  const own = styleDecls(cs, {
    parent: elCs,
    tag: 'span',
    authoredWidth: false,
    authoredHeight: false,
    skipBorders: false,
    positioned: false,
  })
  const decls = walk.book ? bookDecls(own, elCs) : own
  const style = decls.length ? ` style="${escapeMarkup(decls.join(';'))}"` : ''
  // only the look sets a heading's number apart from its words, which a book's contents lack
  const gap = shownHeadingLevel(el) && !/\s$/.test(text) ? ' ' : ''
  return `<span${style}>${escapeMarkup(text)}${gap}</span>`
}
