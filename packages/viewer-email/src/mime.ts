// SPDX-License-Identifier: Apache-2.0
/**
 * Our own MIME reader for eml files (docs/spec/viewers.md, Email): headers with RFC 2047
 * encoded words and RFC 2231 parameters, nested multiparts, base64 and quoted-printable,
 * charsets through `TextDecoder`. DOM-free.
 */
import { binaryString, fromBase64 } from '@gladoffice/platform/base64'
import { escapeMarkup } from '@gladoffice/platform/escape'
import {
  cidOf,
  decodeCharset,
  safeName,
  stringBytes,
  type Attachment,
  type Message,
} from './message'

interface Part {
  headers: Map<string, string>
  /** the raw body, one char per byte */
  body: string
}

/**
 * `binaryString`, by the engine's own decoder where the bytes are all ASCII, as in most mail:
 * with a large attachment the page waits for it.
 */
function byteChars(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    if (text.length === bytes.length) return text
  } catch {
    // bytes that are not UTF-8
  }
  return binaryString(bytes)
}

/** a whole eml file as a message */
export function parseEml(bytes: Uint8Array): Message {
  const raw = byteChars(bytes)
  const root = splitPart(raw)
  // bytes with no header field are no message; an empty file is an empty one (viewers.md)
  if (!root.headers.size && /\S/.test(raw)) throw new Error('No message header')
  const message: Message = {
    subject: header(root, 'subject'),
    from: header(root, 'from'),
    to: header(root, 'to'),
    cc: header(root, 'cc'),
    date: header(root, 'date'),
    attachments: [],
    inline: [],
  }
  const sent = message.date ? new Date(message.date) : undefined
  if (sent && !Number.isNaN(sent.getTime())) message.sent = sent
  const plainComplete = { ok: true }
  walk(root, message, 0, (body) => addBody(message, body, plainComplete))
  if (!plainComplete.ok) delete message.text
  // a part the HTML body does not show (a picture's `src`, as the sanitizer resolves it) is an
  // attachment, whatever its Content-ID
  const shown = new Set(
    [...(message.html ?? '').matchAll(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map((m) =>
      cidOf(m[1] ?? m[2] ?? m[3]!),
    ),
  )
  message.inline = message.inline.filter((part) => {
    if (shown.has(part.contentId!.toLowerCase())) return true
    message.attachments.push(part)
    return false
  })
  return message
}

function splitPart(raw: string): Part {
  const match = /\r?\n\r?\n/.exec(raw)
  const head = match ? raw.slice(0, match.index) : raw
  const body = match ? raw.slice(match.index + match[0].length) : ''
  const headers = new Map<string, string>()
  for (const line of head.replace(/\r?\n(?=[ \t])/g, '').split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    const name = line.slice(0, colon).trim().toLowerCase()
    // a field name is printable ASCII without a colon (RFC 5322, 2.2)
    if (!/^[!-9;-~]+$/.test(name)) continue
    // the first of a repeated header wins
    if (!headers.has(name)) headers.set(name, line.slice(colon + 1).trim())
  }
  return { headers, body }
}

/** a header's text: raw 8-bit bytes read as UTF-8 where they are, encoded words decoded */
function header(part: Part, name: string): string {
  const raw = part.headers.get(name)
  return raw === undefined ? '' : decodeWords(rawText(raw))
}

function rawText(raw: string): string {
  // eslint-disable-next-line no-control-regex
  if (!/[^\x00-\x7f]/.test(raw)) return raw
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(stringBytes(raw))
  } catch {
    return decodeCharset(stringBytes(raw), 'windows-1252')
  }
}

const ENCODED_WORD = /=\?([^?\s]+)\?([bqBQ])\?([^?\s]*)\?=/g

/** RFC 2047: encoded words decoded; the white space between two of them dropped */
function decodeWords(text: string): string {
  return text
    .replace(/(=\?[^?\s]+\?[bqBQ]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bqBQ]\?[^?\s]*\?=)/g, '$1')
    .replace(ENCODED_WORD, (_, charset: string, encoding: string, data: string) => {
      const label = charset.split('*')[0]!
      const bytes =
        encoding.toUpperCase() === 'B'
          ? base64Bytes(data)
          : stringBytes(qpDecode(data.replace(/_/g, ' ')))
      return decodeCharset(bytes, label)
    })
}

/** `type/subtype; a=b; c="d"` with RFC 2231 continuations and charsets */
function parseParams(value: string): { value: string; params: Map<string, string> } {
  const [first = '', ...rest] = splitOutsideQuotes(value)
  const params = new Map<string, string>()
  const pieces = new Map<string, { index: number; text: string; encoded: boolean }[]>()
  for (const item of rest) {
    const eq = item.indexOf('=')
    if (eq < 0) continue
    const key = item.slice(0, eq).trim().toLowerCase()
    let text = item.slice(eq + 1).trim()
    if (text.startsWith('"'))
      text = text.slice(1, text.endsWith('"') ? -1 : undefined).replace(/\\(.)/g, '$1')
    const m = /^(.+?)(?:\*(\d+))?(\*)?$/.exec(key)!
    if (m[2] === undefined && !m[3]) {
      params.set(key, decodeWords(rawText(text)))
      continue
    }
    const list = pieces.get(m[1]!) ?? []
    list.push({ index: Number(m[2] ?? 0), text, encoded: Boolean(m[3]) })
    pieces.set(m[1]!, list)
  }
  for (const [key, list] of pieces) {
    list.sort((a, b) => a.index - b.index)
    let charset = 'utf-8'
    let bytes = ''
    for (const piece of list) {
      let text = piece.text
      if (piece.encoded && piece.index === 0) {
        const m = /^([^']*)'[^']*'(.*)$/.exec(text)
        if (m) {
          charset = m[1] || charset
          text = m[2]!
        }
      }
      bytes += piece.encoded
        ? text.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) =>
            String.fromCharCode(parseInt(hex, 16)),
          )
        : text
    }
    params.set(key, decodeCharset(stringBytes(bytes), charset))
  }
  return { value: first.trim().toLowerCase(), params }
}

function splitOutsideQuotes(text: string): string[] {
  const out: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '\\' && quoted) {
      current += c + (text[++i] ?? '')
      continue
    }
    if (c === '"') quoted = !quoted
    if (c === ';' && !quoted) {
      out.push(current)
      current = ''
    } else current += c
  }
  out.push(current)
  return out
}

/** base64 read leniently, as mail holds it: line breaks, stray characters and missing padding */
function base64Bytes(text: string): Uint8Array {
  try {
    // line breaks and missing padding are fine with it
    return fromBase64(text)
  } catch {
    // stray characters, or a part cut off
  }
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '')
  const padded = clean.length % 4 === 1 ? clean.slice(0, -1) : clean
  try {
    return fromBase64(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  } catch {
    return new Uint8Array()
  }
}

function qpDecode(text: string): string {
  return text
    .replace(/[ \t]+(?=\r?\n)/g, '')
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

function bodyBytes(part: Part): Uint8Array {
  const encoding = (part.headers.get('content-transfer-encoding') ?? '').trim().toLowerCase()
  if (encoding === 'base64') return base64Bytes(part.body)
  if (encoding === 'quoted-printable') return stringBytes(qpDecode(part.body))
  return stringBytes(part.body)
}

function children(part: Part, boundary: string): Part[] {
  const parts: Part[] = []
  const sep = `--${boundary}`
  let start: number | undefined
  for (const match of part.body.matchAll(/^--[^\n]*\n?/gm)) {
    const line = match[0].trimEnd()
    if (line !== sep && line !== `${sep}--`) continue
    // Only the line break before the delimiter belongs to it (RFC 2046, 5.1.1).
    if (start !== undefined)
      parts.push(splitPart(part.body.slice(start, match.index).replace(/\r?\n$/, '')))
    if (line !== sep) return parts
    start = match.index + match[0].length
  }
  if (start !== undefined) parts.push(splitPart(part.body.slice(start)))
  return parts
}

const EXTENSIONS: Record<string, string> = {
  'message/rfc822': 'eml',
  'text/plain': 'txt',
  'text/html': 'html',
  'text/calendar': 'ics',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
}

/** multiparts nested deeper are left out: real mail nests a few levels, and each level
 * scans its whole body again (a crafted message nested 20,000 deep took minutes) */
const MAX_DEPTH = 32

/** one body: a single text part, or the versions of a `multipart/alternative` */
interface Body {
  text?: string
  html?: string
}

/**
 * The bodies in order (viewers.md, Bodies and parts). The HTML body holds them all, a plain
 * one as preformatted text; the plain body is dropped once a body has HTML and no plain
 * version, as it would then miss that body.
 */
function addBody(message: Message, body: Body, plainComplete: { ok: boolean }): void {
  const { text, html } = body
  if (html !== undefined) {
    const before = message.text !== undefined ? plainHtml(message.text) : ''
    message.html = (message.html ?? before) + html
    if (text === undefined) plainComplete.ok = false
  } else if (text !== undefined && message.html !== undefined) message.html += plainHtml(text)
  if (text !== undefined)
    message.text = message.text === undefined ? text : `${message.text.trimEnd()}\n\n${text}`
}

const plainHtml = (text: string) =>
  `<pre style="white-space:pre-wrap;font:inherit">${escapeMarkup(text)}</pre>`

function walk(part: Part, message: Message, depth: number, add: (body: Body) => void): void {
  const type = parseParams(part.headers.get('content-type') ?? 'text/plain')
  const disposition = parseParams(part.headers.get('content-disposition') ?? '')
  if (type.value.startsWith('multipart/')) {
    const boundary = type.params.get('boundary')
    if (!boundary || depth >= MAX_DEPTH) return
    if (type.value !== 'multipart/alternative') {
      for (const child of children(part, boundary)) walk(child, message, depth + 1, add)
      return
    }
    // the versions of one body: the first plain and the first HTML one; a blank plain version
    // is none, so an HTML-only body is not hidden by a plain footer after it
    const versions: Body = {}
    for (const child of children(part, boundary))
      walk(child, message, depth + 1, (body) => {
        if (body.text?.trim()) versions.text ??= body.text
        versions.html ??= body.html
      })
    if (versions.html === undefined && versions.text === undefined) versions.text = ''
    add(versions)
    return
  }
  const name = disposition.params.get('filename') ?? type.params.get('name')
  const isText = type.value === 'text/plain' || type.value === 'text/html' || type.value === ''
  if (isText && disposition.value !== 'attachment' && !name) {
    const text = decodeCharset(bodyBytes(part), type.params.get('charset'))
    add(type.value === 'text/html' ? { html: text } : { text })
    return
  }
  const mimeType = type.value || 'application/octet-stream'
  const contentId = (part.headers.get('content-id') ?? '').trim().replace(/^<|>$/g, '')
  const count = message.attachments.length + message.inline.length + 1
  const attachment: Attachment = {
    name: safeName(name ?? `attachment-${count}.${EXTENSIONS[mimeType] ?? 'bin'}`),
    mimeType,
    bytes: bodyBytes(part),
    ...(contentId ? { contentId } : {}),
  }
  if (contentId && disposition.value !== 'attachment') message.inline.push(attachment)
  else message.attachments.push(attachment)
}
