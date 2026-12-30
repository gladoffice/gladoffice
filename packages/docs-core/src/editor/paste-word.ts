// SPDX-License-Identifier: Apache-2.0
/**
 * What Word's clipboard holds beyond plain HTML (docs/spec/docs-native-clipboard.md, Word's
 * pictures, tables and lists): the pictures' bytes, in the RTF beside the HTML, the borders of
 * table cells, content controls, and lists, which Word writes as paragraphs.
 */
import { escapeMarkup } from '@gladoffice/platform/escape'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { formatColor, parseColor } from '@gladoffice/ui/color'
import { isForeignPasteHtml } from './paste-source'

interface RtfPicture {
  /** null for a kind no page shows (a metafile) or bytes that are none */
  dataUrl: string | null
  /** each side as drawn, in px, and the whole picture's over what its crop leaves */
  width: { shown: number; scale: number }
  height: { shown: number; scale: number }
}

/** RTF groups whose pictures the HTML does not show: second copies for old readers, list
 *  bullets, headers and footers; and notes and comments, which it shows in another place. */
const NOT_IN_HTML =
  /^(?:nonshppict|shprslt|listpicture|background|header[lrf]?|footer[lrf]?|footnote|annotation)$/
const RTF_TOKEN = /\\([a-z]+)(-?\d+)? ?|\\[^a-z]|[{}]/g

function hexBytes(text: string): Uint8Array | null {
  const hex = text.replace(/\s+/g, '')
  if (!hex || hex.length % 2 || /[^\da-f]/i.test(hex)) return null
  const digit = (at: number) => {
    const code = hex.charCodeAt(at)
    return (code & 15) + (code > 57 ? 9 : 0)
  }
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = digit(2 * i) * 16 + digit(2 * i + 1)
  return bytes
}

/** The pictures of an RTF text that its HTML twin shows too, in their order. */
function rtfPictures(rtf: string): RtfPicture[] {
  const found: RtfPicture[] = []
  let depth = 0
  let skipped = Infinity
  let pict: { depth: number; words: Map<string, number>; bytesFrom: number } | null = null
  // a floating picture is drawn at its shape's size
  let shape: { depth: number; words: Map<string, number> } | null = null
  for (const { 0: token, 1: word, 2: value, index } of rtf.matchAll(RTF_TOKEN)) {
    if (token === '{') depth++
    else if (token === '}') {
      if (pict?.depth === depth) {
        const { words, bytesFrom } = pict
        const side = (axis: 'w' | 'h', from: string, to: string) => {
          const of = (name: string) => words.get(name) ?? 0
          const goal = of(`pic${axis}goal`)
          const left = goal - of(`piccrop${from[0]}`) - of(`piccrop${to[0]}`)
          const percent = words.get(axis === 'w' ? 'picscalex' : 'picscaley') ?? 100
          const twips = shape
            ? (shape.words.get(`shp${to}`) ?? 0) - (shape.words.get(`shp${from}`) ?? 0)
            : (left * percent) / 100
          return { shown: twips / 15, scale: goal / left || 1 }
        }
        const mime = words.has('pngblip') ? 'png' : words.has('jpegblip') ? 'jpeg' : null
        const bytes = mime && hexBytes(rtf.slice(bytesFrom, index))
        found.push({
          dataUrl: bytes && bytesToDataUrl(bytes, `image/${mime}`),
          width: side('w', 'left', 'right'),
          height: side('h', 'top', 'bottom'),
        })
        pict = null
      }
      if (depth === skipped) skipped = Infinity
      if (depth === shape?.depth) shape = null
      depth--
    } else if (word && pict) {
      if (pict.depth === depth) pict.words.set(word, Number(value ?? 1))
    } else if (word && skipped === Infinity) {
      if (NOT_IN_HTML.test(word)) skipped = depth
      else if (word === 'pict') pict = { depth, words: new Map(), bytesFrom: 0 }
      else if (word === 'shpinst') shape = { depth, words: new Map() }
      else if (shape?.depth === depth) shape.words.set(word, Number(value ?? 1))
    }
    // the bytes are what follows the last word or inner group
    if (pict) pict.bytesFrom = index + token.length
  }
  return found
}

/**
 * Pasted HTML with the pictures it only names by an address no page can read (Word's `file:`)
 * filled in from the RTF beside it, and how many stay `missing`. The two hold them in the same
 * order, notes apart. A wrong picture is worse than none: when their numbers differ none is
 * taken, and one only at the size the HTML gives it.
 */
export function withRtfPictures(html: string, rtf: string): { html: string; missing: number } {
  if (!/<img\b/i.test(html) || !isForeignPasteHtml(html)) return { html, missing: 0 }
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  const unread = [...doc.querySelectorAll<HTMLImageElement>('img[src]')].filter(
    (img) => !/^\s*(?:https?:|data:|\/\/|$)/i.test(img.getAttribute('src')!),
  )
  const inText = unread.filter(
    (img) => !img.closest('[style*="note-list"],[style*="comment-list"]'),
  )
  const held = inText.length && rtf ? rtfPictures(rtf) : []
  if (held.length !== inText.length) return { html, missing: unread.length }
  let missing = unread.length
  inText.forEach((img, i) => {
    const picture = held[i]!
    const agrees = (['width', 'height'] as const).every((side) => {
      const shown = Number(img.getAttribute(side))
      return shown > 0 && Math.abs(shown - picture[side].shown) <= Math.max(2, shown * 0.03)
    })
    if (!picture.dataUrl || !agrees) return
    missing--
    img.setAttribute('src', picture.dataUrl)
    // in the line of text, as in Word, and so also in a table cell
    img.setAttribute('data-inline-image', '1')
    for (const side of ['width', 'height'] as const)
      img.setAttribute(
        side,
        String(Math.round(Number(img.getAttribute(side)) * picture[side].scale)),
      )
  })
  return missing < unread.length
    ? { html: doc.documentElement.outerHTML, missing }
    : { html, missing }
}

// apart from the keys an opened file's controls count up from 0
let pastedControls = 0
const madeControls = new WeakMap<Element, Record<string, unknown>>()

/**
 * The content control Word's `<w:Sdt Title SdtTag Text ShowingPlcHdr>` names, as a new one:
 * its title and tag, whether it holds plain text and whether it shows its placeholder, inside
 * the one around it. An unnamed one round what Word generated (a table of contents) is left out.
 */
export function pastedControl(el: HTMLElement): Record<string, unknown> | false {
  if (el.localName !== 'w:sdt') return false
  const has = (name: string) => el.getAttribute(name)?.toLowerCase() === 't'
  const named = (tag: string, name: string) => {
    // a character no XML may hold would leave a file Word cannot open
    const value = el.getAttribute(name)?.replace(/[\p{Cc}\ufffe\uffff]/gu, '')
    return value ? `<w:${tag} w:val="${escapeMarkup(value)}"/>` : ''
  }
  const names = named('alias', 'title') + named('tag', 'sdttag')
  if (!names && has('sdtdocpart')) return false
  const pr =
    names + (has('showingplchdr') ? '<w:showingPlcHdr/>' : '') + (has('text') ? '<w:text/>' : '')
  // the save keeps the placeholder while the text is this one, which the paste collapses
  const text = el.textContent.replace(/[ \t\r\n\f]+/g, ' ').replace(/^ | $/g, '')
  let outer = el.parentElement
  while (outer && !madeControls.has(outer)) outer = outer.parentElement
  const parent = outer && madeControls.get(outer)
  const control = { key: --pastedControls, pr: `<w:sdtPr>${pr}</w:sdtPr>`, text, parent }
  madeControls.set(el, control)
  return control
}

/**
 * Word's list paragraphs (`mso-list:l0 level2 lfo1`, the number or bullet as text in a span
 * marked `mso-list:Ignore`) as HTML lists. A heading keeps its number as text.
 */
export function withWordLists(html: string): string {
  if (!/mso-list:\s*ignore/i.test(html)) return html
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  let last: { root: Element; list: Element; key: string } | undefined
  let numbered = false
  for (const p of doc.querySelectorAll('p[style*="mso-list"]')) {
    const [, id, level] = /mso-list:\s*(\S+)\s+level([1-9])/i.exec(p.getAttribute('style')!) ?? []
    const marker = [...p.querySelectorAll('[style*="mso-list"]')].find((el) =>
      /mso-list:\s*ignore/i.test(el.getAttribute('style')!),
    )
    if (!marker) continue
    const label = marker.textContent.trim()
    // Word's hollow bullet is the letter o
    const kind = /[\p{L}\p{N}]/u.test(label) && label !== 'o' ? 'ol' : 'ul'
    const key = `${id} ${level} ${kind}`
    const item = doc.createElement('li')
    for (const { name, value } of p.attributes) item.setAttribute(name, value)
    marker.remove()
    item.append(...p.childNodes)
    if (last?.key === key && p.previousElementSibling === last.root) {
      p.remove()
    } else {
      const root = doc.createElement(kind)
      let list = root
      for (let n = 1; n < Number(level); n++) list = list.appendChild(doc.createElement(kind))
      p.replaceWith(root)
      last = { root, list, key }
      // a first 1 goes on with the list before the paste, as in other HTML (numberListItems)
      const number = /^\d+(?=\D?$)/.exec(label)?.[0]
      if (number && (number !== '1' || numbered)) item.setAttribute('value', number)
    }
    numbered ||= kind === 'ol'
    last.list.append(item)
  }
  return doc.documentElement.outerHTML
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const
type Border = { style: string; szEighths?: number; color?: string }
/** `border`, `border-top` and Word's own `mso-border-alt`, `mso-border-top-alt`: the last two
 *  hold a line's real width, which the HTML ones round up to 1 pt. */
const BORDER = /^\s*(mso-)?border(?:-(top|right|bottom|left))?(?:-alt)?\s*:(.*)$/i
const STYLES: Record<string, string> = { double: 'double', dotted: 'dotted', dashed: 'dashed' }

function borderOf(value: string): Border {
  const border: Border = { style: 'none' }
  let points = 0.5
  for (const word of value.toLowerCase().match(/[a-z]+\([^)]*\)|\S+/g) ?? []) {
    const width = /^([\d.]+)(pt|px)$/.exec(word)
    const color = !width && parseColor(word)
    // 1 px is how this editor draws, and copies, Word's usual ½ pt
    if (word === '1px') points = 0.5
    else if (width) points = Number(width[1]) * (width[2] === 'px' ? 0.75 : 1)
    else if (color) border.color = formatColor({ ...color, a: 1 }).slice(1)
    else if (/^(?:solid|double|dotted|dashed|inset|outset|groove|ridge)$/.test(word))
      border.style = STYLES[word] ?? 'single'
  }
  if (border.style === 'none' || !(points > 0) || /\btransparent\b/i.test(value))
    return { style: 'none' }
  // of a double line, Word's file holds the width of one of its two lines and their gap
  const line = border.style === 'double' ? points / 3 : points
  return { ...border, szEighths: Math.min(96, Math.max(2, Math.round(line * 8))) }
}

/** A pasted table cell's borders from its inline style, or null when it declares none. */
export function pastedCellBorders(el: HTMLElement): Record<string, Border> | null {
  const css: Record<string, Border> = {}
  const word: Record<string, Border> = {}
  for (const declaration of (el.getAttribute('style') ?? '').split(';')) {
    const [, mso, side, value] = BORDER.exec(declaration) ?? []
    if (value === undefined) continue
    for (const name of side ? [side.toLowerCase()] : SIDES)
      (mso ? word : css)[name] = borderOf(value)
  }
  const borders = { ...css, ...word }
  return Object.keys(borders).length ? borders : null
}
