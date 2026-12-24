// SPDX-License-Identifier: Apache-2.0
/**
 * What Word's clipboard holds beyond plain HTML (docs/spec/docs-native-clipboard.md, Word's
 * pictures and Word's tables): the pictures' bytes, in the RTF beside the HTML, and the
 * borders of table cells.
 */
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { formatColor, parseColor } from '@gladoffice/ui/color'
import { isForeignPasteHtml } from './paste-web-html'

interface RtfPicture {
  /** null for a kind no page shows (a metafile) or bytes that are none */
  dataUrl: string | null
  /** the whole picture's size over the size its crop leaves */
  scale: { width: number; height: number }
}

/** RTF groups whose pictures the HTML does not show: second copies for old readers, list
 *  bullets, headers and footers. */
const NOT_IN_HTML = /^(?:nonshppict|shprslt|listpicture|background|header[lrf]?|footer[lrf]?)$/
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
  for (const { 0: token, 1: word, 2: value, index } of rtf.matchAll(RTF_TOKEN)) {
    if (token === '{') depth++
    else if (token === '}') {
      if (pict?.depth === depth) {
        const { words, bytesFrom } = pict
        const of = (name: string) => words.get(name) ?? 0
        const whole = (goal: number, cut: number) => (goal > cut ? goal / (goal - cut) : 1)
        const mime = words.has('pngblip') ? 'png' : words.has('jpegblip') ? 'jpeg' : null
        const bytes = mime && hexBytes(rtf.slice(bytesFrom, index))
        found.push({
          dataUrl: bytes && bytesToDataUrl(bytes, `image/${mime}`),
          scale: {
            width: whole(of('picwgoal'), of('piccropl') + of('piccropr')),
            height: whole(of('pichgoal'), of('piccropt') + of('piccropb')),
          },
        })
        pict = null
      }
      if (depth === skipped) skipped = Infinity
      depth--
    } else if (word && pict) {
      if (pict.depth === depth) pict.words.set(word, Number(value ?? 1))
    } else if (word && skipped === Infinity) {
      if (NOT_IN_HTML.test(word)) skipped = depth
      else if (word === 'pict') pict = { depth, words: new Map(), bytesFrom: 0 }
    }
    // the bytes are what follows the last word or inner group
    if (pict) pict.bytesFrom = index + token.length
  }
  return found
}

/**
 * Pasted HTML with the pictures it only names by an address no page can read (Word's `file:`)
 * filled in from the RTF beside it, and how many stay `missing`. The two hold them in the same
 * order; when their numbers differ, none is taken, as each could be another one's.
 */
export function withRtfPictures(html: string, rtf: string): { html: string; missing: number } {
  if (!/<img\b/i.test(html) || !isForeignPasteHtml(html)) return { html, missing: 0 }
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  const unread = [...doc.querySelectorAll<HTMLImageElement>('img[src]')].filter(
    (img) => !/^\s*(?:https?:|data:|\/\/|$)/i.test(img.getAttribute('src')!),
  )
  const held = unread.length && rtf ? rtfPictures(rtf) : []
  if (held.length !== unread.length) return { html, missing: unread.length }
  let missing = 0
  unread.forEach((img, i) => {
    const { dataUrl, scale } = held[i]!
    if (!dataUrl) {
      missing++
      return
    }
    img.setAttribute('src', dataUrl)
    // in the line of text, as in Word, and so also in a table cell
    img.setAttribute('data-inline-image', '1')
    for (const side of ['width', 'height'] as const) {
      const shown = Number(img.getAttribute(side))
      if (shown > 0) img.setAttribute(side, String(Math.round(shown * scale[side])))
    }
  })
  return missing < unread.length
    ? { html: doc.documentElement.outerHTML, missing }
    : { html, missing }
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
    if (width) points = Number(width[1]) * (width[2] === 'px' ? 0.75 : 1)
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
