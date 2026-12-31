// SPDX-License-Identifier: Apache-2.0
// The HTML export's page markup as JSX for a Remotion project (docs/spec/video.md, 13):
// the markup is parsed (through the Trusted Types policy) and walked, each node written as
// real JSX: style strings as style objects, attributes by their React names, text as string
// literals, pictures as `<Img>`, a carried file as `staticFile(…)`. No HTML string is ever
// handed to React.
import { trustedHtml } from '@gladoffice/platform/trusted-types'

interface JsxOptions {
  /** changes the parsed markup before it is written */
  prepare?: (root: DocumentFragment) => void
  /** the files the project carries in `public/` (`media/…`, `fonts/…`) */
  files: ReadonlySet<string>
  /**
   * the animated style of an element (`id`), one of its paragraphs (`id#n`) or a letter
   * (`data-letter`): JS expressions
   */
  styleOf?: (key: string) => Record<string, string> | undefined
  /** an element's own time: its JSX wrapped in a `<Sequence>` */
  sequenceOf?: (id: string) => { from: number; durationInFrames: number } | undefined
  /** a video player's JSX inside the element `id` (null: left out) */
  video?: (node: Element, id: string) => string | null
}

/** HTML attribute names whose React name is not their camelCase */
const ATTR: Record<string, string> = {
  class: 'className',
  for: 'htmlFor',
  tabindex: 'tabIndex',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  crossorigin: 'crossOrigin',
  srcset: 'srcSet',
  readonly: 'readOnly',
  maxlength: 'maxLength',
  minlength: 'minLength',
  contenteditable: 'contentEditable',
  spellcheck: 'spellCheck',
  autocomplete: 'autoComplete',
  autoplay: 'autoPlay',
  playsinline: 'playsInline',
  novalidate: 'noValidate',
  inputmode: 'inputMode',
  enterkeyhint: 'enterKeyHint',
  'xlink:href': 'xlinkHref',
  'xml:space': 'xmlSpace',
  'xml:lang': 'xmlLang',
  'xmlns:xlink': 'xmlnsXlink',
}
/** attributes whose presence is `true` */
const BOOLEAN = new Set([
  'disabled',
  'checked',
  'hidden',
  'readonly',
  'required',
  'multiple',
  'muted',
  'loop',
  'open',
  'novalidate',
])
const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'source', 'track', 'wbr'])

const camel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
const str = (s: string) => JSON.stringify(s)

/** a CSS property's React style key */
function styleKey(prop: string): string {
  if (prop.startsWith('--')) return prop
  const p = prop.toLowerCase()
  if (p.startsWith('-ms-')) return camel(p.slice(1))
  if (p.startsWith('-')) return camel(p.slice(1)).replace(/^./, (c) => c.toUpperCase())
  return camel(p)
}

/** a declaration list split at `;` outside brackets and quotes */
function declarations(style: string): [string, string][] {
  const out: [string, string][] = []
  let depth = 0
  let quote = ''
  let start = 0
  const take = (end: number) => {
    const d = style.slice(start, end)
    const colon = d.indexOf(':')
    if (colon > 0) {
      const value = d
        .slice(colon + 1)
        .replace(/!\s*important\s*$/i, '')
        .trim()
      if (value) out.push([d.slice(0, colon).trim(), value])
    }
    start = end + 1
  }
  for (let i = 0; i < style.length; i++) {
    const c = style[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth = Math.max(0, depth - 1)
    else if (c === ';' && depth === 0) take(i)
  }
  take(style.length)
  return out
}

/** a CSS text as a JS expression: every `url(…)` of a carried file through `staticFile` */
export function cssExpr(css: string, files: ReadonlySet<string>): string {
  const parts: string[] = []
  let last = 0
  for (const m of css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)) {
    if (!files.has(m[2]!)) continue
    parts.push(str(css.slice(last, m.index) + 'url('), `staticFile(${str(m[2]!)})`)
    last = m.index! + m[0].length
    parts.push(str(')'))
  }
  if (!parts.length) return str(css)
  parts.push(str(css.slice(last)))
  return parts.filter((p) => p !== '""').join(' + ')
}

/** a style object literal from a style string and animated entries (which win) */
function styleObject(
  style: string,
  files: ReadonlySet<string>,
  animated: Record<string, string> = {},
): string {
  const entries = new Map<string, string>()
  for (const [prop, value] of declarations(style))
    entries.set(styleKey(prop), cssExpr(value, files))
  for (const [k, v] of Object.entries(animated)) entries.set(k, v)
  if (!entries.size) return '{}'
  const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : str(k))
  return `{ ${[...entries].map(([k, v]) => `${key(k)}: ${v}`).join(', ')} }`
}

/** the JSX attributes of `node` (`style` with `animated` merged) */
function attributes(
  node: Element,
  files: ReadonlySet<string>,
  animated: Record<string, string> | undefined,
): string {
  const out: string[] = []
  const tag = node.localName
  const form = tag === 'input' || tag === 'textarea' || tag === 'select'
  let styled = false
  for (const { name, value } of Array.from(node.attributes)) {
    const n = name.toLowerCase()
    if (n.startsWith('on')) continue
    if (n === 'style') {
      out.push(`style={${styleObject(value, files, animated)}}`)
      styled = true
      continue
    }
    if (form && n === 'value') {
      out.push(`defaultValue={${str(value)}}`)
      continue
    }
    if (form && n === 'checked') {
      out.push('defaultChecked')
      continue
    }
    if (tag === 'option' && n === 'selected') continue
    let key = ATTR[n]
    if (!key) {
      if (n.includes(':')) continue
      key = n.startsWith('data-') || n.startsWith('aria-') ? n : camel(name)
    }
    if (value === '' && BOOLEAN.has(n)) out.push(key)
    else if (files.has(value)) out.push(`${key}={staticFile(${str(value)})}`)
    else out.push(`${key}={${str(value)}}`)
  }
  if (!styled && animated && Object.keys(animated).length)
    out.push(`style={${styleObject('', files, animated)}}`)
  return out.length ? ' ' + out.join(' ') : ''
}

/** `markup` as JSX lines indented by `indent` spaces */
export function markupJsx(markup: string, opts: JsxOptions, indent = 0): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  opts.prepare?.(tpl.content)
  const lines: string[] = []
  const pad = (n: number) => ' '.repeat(n)
  const walk = (node: Node, depth: number, elId: string | undefined) => {
    if (node.nodeType === 3) {
      const text = node.textContent ?? ''
      if (text) lines.push(pad(depth) + `{${str(text)}}`)
      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element
    const tag = el.localName
    if (tag === 'script' || tag === 'audio' || tag === 'template') return
    const id = el.getAttribute('data-el-id') ?? undefined
    const owner = id ?? elId
    if (tag === 'video') {
      const jsx = owner ? opts.video?.(el, owner) : null
      if (jsx) lines.push(...jsx.split('\n').map((l) => pad(depth) + l))
      return
    }
    const para = el.getAttribute('data-para-index')
    const letter = el.getAttribute('data-letter')
    const key = id ?? letter ?? (para !== null && owner ? `${owner}#${para}` : undefined)
    const animated = key ? opts.styleOf?.(key) : undefined
    const seq = id ? opts.sequenceOf?.(id) : undefined
    let d = depth
    if (seq) {
      lines.push(
        pad(d) +
          `<Sequence from={${seq.from}} durationInFrames={${seq.durationInFrames}} layout="none">`,
      )
      d += 2
    }
    const name = tag === 'img' ? 'Img' : tag
    const attrs = attributes(el, opts.files, animated)
    if (tag === 'style') {
      lines.push(pad(d) + `<style>{${cssExpr(el.textContent ?? '', opts.files)}}</style>`)
    } else if (!el.childNodes.length || VOID.has(tag)) {
      lines.push(pad(d) + `<${name}${attrs} />`)
    } else {
      lines.push(pad(d) + `<${name}${attrs}>`)
      for (const child of Array.from(el.childNodes)) walk(child, d + 2, owner)
      lines.push(pad(d) + `</${name}>`)
    }
    if (seq) lines.push(pad(depth) + '</Sequence>')
  }
  for (const child of Array.from(tpl.content.childNodes)) walk(child, indent, undefined)
  return lines.join('\n')
}
