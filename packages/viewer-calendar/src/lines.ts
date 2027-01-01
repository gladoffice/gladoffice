// SPDX-License-Identifier: Apache-2.0
/**
 * Content lines, the shape iCalendar (RFC 5545) and vCard (RFC 2426, 6350 and 2.1) share:
 * `group.NAME;PARAM=a,b;PARAM2="c":value`, folded lines joined, text escapes undone.
 * DOM-free.
 */

import { atOnce } from '@gladoffice/platform/slices'
import { decodeText } from '@gladoffice/platform/text'

export interface ContentLine {
  raw: string
  name: string
  /** parameter values by upper-case name; a vCard 2.1 bare type is a `TYPE` value */
  params: Map<string, string[]>
  value: string
}

/** the bytes with their folds (CRLF or LF, then a space or tab) taken out */
function unfoldBytes(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  let length = 0
  for (let at = 0; at < bytes.length; at++) {
    const end = bytes[at] === 13 && bytes[at + 1] === 10 ? at + 1 : at
    if (bytes[end] === 10 && (bytes[end + 1] === 32 || bytes[end + 1] === 9)) at = end + 1
    else out[length++] = bytes[at]!
  }
  return out.subarray(0, length)
}

/**
 * The text of a file without its byte-order mark: UTF-8, else UTF-8 whose folds split
 * characters (RFC 5545, 3.1: some writers fold by bytes), else the encoding the platform's
 * legacy reader finds (vCard 2.1 from older Outlook and phones is in the system code page)
 */
export async function fileText(bytes: Uint8Array): Promise<string> {
  const unicode = decodeText(bytes) ?? decodeText(unfoldBytes(bytes))
  if (unicode) return unicode.text
  const legacy = await import('@gladoffice/platform/text-legacy')
  const text = legacy.decodeText(bytes)?.text ?? new TextDecoder().decode(bytes)
  return text.replace(/^\uFEFF/, '')
}

/** the file's content lines, unfolded; quoted-printable 2.1 values joined at their soft breaks */
export const contentLines = (text: string): ContentLine[] => atOnce(lineSteps(text))

/** `contentLines` in small steps (`inSlices`) */
export function* lineSteps(text: string): Generator<void, ContentLine[]> {
  const raw = text.split(/\r\n|\n|\r/)
  const out: ContentLine[] = []
  let current: string | null = null
  const flush = () => {
    if (current !== null) {
      const line = parseLine(current)
      if (line) out.push(line)
    }
    current = null
  }
  for (const line of raw) {
    yield
    if ((line.startsWith(' ') || line.startsWith('\t')) && current !== null) {
      current += line.slice(1)
      continue
    }
    if (
      current &&
      /^[A-Za-z0-9+/]+=*$/.test(line) &&
      /^(?:[^:;]+\.)?PHOTO;[^:]*ENCODING=BASE64[;:]/i.test(current)
    ) {
      current += line
      continue
    }
    // quoted-printable soft line break (vCard 2.1): the value goes on, unindented
    if (current?.endsWith('=') && /ENCODING=QUOTED-PRINTABLE/i.test(current.split(':')[0]!)) {
      current = current.slice(0, -1) + line
      continue
    }
    flush()
    current = line
  }
  flush()
  return out
}

function parseLine(line: string): ContentLine | null {
  let at = 0
  let quoted = false
  const parts: string[] = []
  let start = 0
  for (; at < line.length; at++) {
    const c = line[at]
    if (c === '"') quoted = !quoted
    else if (!quoted && c === ';') {
      parts.push(line.slice(start, at))
      start = at + 1
    } else if (!quoted && c === ':') break
  }
  if (at >= line.length) return null
  parts.push(line.slice(start, at))
  const name = parts[0]!.replace(/^.*\./, '').trim().toUpperCase()
  if (!name) return null
  const params = new Map<string, string[]>()
  for (const part of parts.slice(1)) {
    const eq = part.indexOf('=')
    const key = eq < 0 ? 'TYPE' : part.slice(0, eq).trim().toUpperCase()
    const values = eq < 0 ? [part] : splitParam(part.slice(eq + 1))
    params.set(key, [...(params.get(key) ?? []), ...values])
  }
  return { raw: line, name, params, value: line.slice(at + 1) }
}

function splitParam(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/"([^"]*)"|([^,]+)/g)) {
    for (const v of (m[1] ?? m[2] ?? '').split(',')) if (v.trim()) out.push(v.trim())
  }
  return out
}

/** the first value of a parameter */
export const param = (line: ContentLine, key: string): string | undefined =>
  line.params.get(key)?.[0]

/** TEXT escapes undone: `\n`, `\,`, `\;`, `\\` */
export function unescapeText(text: string): string {
  return text.replace(/\\([nN,;:\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
}

/** a value split at the separators that are not escaped, each part unescaped */
export function splitEscaped(text: string, separator: ',' | ';'): string[] {
  const out: string[] = []
  let current = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '\\' && i + 1 < text.length) {
      current += c + text[++i]
    } else if (c === separator) {
      out.push(current)
      current = ''
    } else current += c
  }
  out.push(current)
  return out.map(unescapeText)
}
