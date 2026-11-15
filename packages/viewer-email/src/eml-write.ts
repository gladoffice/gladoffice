// SPDX-License-Identifier: Apache-2.0
/**
 * A message written as an eml file (Save As EML; a msg's attached messages): UTF-8
 * throughout, non-ASCII headers as RFC 2047 encoded words, file names as RFC 2231
 * parameters, every body part in base64 so it reads back byte for byte. DOM-free.
 */
import { toBase64 } from '@gladoffice/platform/base64'
import type { Attachment, Message } from './message'

let boundaryCount = 0
const boundary = () => `=_gladoffice_${Date.now().toString(36)}_${(boundaryCount++).toString(36)}`

// eslint-disable-next-line no-control-regex
const NON_ASCII = /[^\x00-\x7f]/

/** base64 in lines of 76 characters, as MIME bodies are written */
function base64(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/.{76}(?=.)/g, '$&\r\n')
}

/** text as encoded words of at most 45 bytes each, folded onto their own lines */
function encodeWords(text: string): string {
  const words: string[] = []
  let chunk = ''
  const encoder = new TextEncoder()
  for (const char of text) {
    if (encoder.encode(chunk + char).length > 45) {
      words.push(chunk)
      chunk = ''
    }
    chunk += char
  }
  if (chunk) words.push(chunk)
  return words.map((w) => `=?UTF-8?B?${base64(encoder.encode(w))}?=`).join('\r\n ')
}

const unstructured = (text: string) => (NON_ASCII.test(text) ? encodeWords(text) : text)

/** an address list: the non-ASCII display names encoded, the addresses kept */
const addresses = (text: string) =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[^<>,]*[^\x00-\x7f][^<>,]*/g, (run) => {
    const lead = /^\s*/.exec(run)![0]
    const trail = /\s*$/.exec(run)![0]
    return lead + encodeWords(run.trim()) + trail
  })

function fileParam(name: string, key: 'filename' | 'name'): string {
  if (!NON_ASCII.test(name) && !/["\\]/.test(name)) return `${key}="${name}"`
  const encoded = [...new TextEncoder().encode(name)]
    .map((b) =>
      /[A-Za-z0-9._-]/.test(String.fromCharCode(b))
        ? String.fromCharCode(b)
        : `%${b.toString(16).toUpperCase().padStart(2, '0')}`,
    )
    .join('')
  return `${key}*=utf-8''${encoded}`
}

type Node = { head: string[]; body: string }

const textPart = (type: string, text: string): Node => ({
  head: [`Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64'],
  body: base64(new TextEncoder().encode(text)),
})

const filePart = (file: Attachment, inline: boolean): Node => ({
  head: [
    `Content-Type: ${file.mimeType}; ${fileParam(file.name, 'name')}`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: ${inline ? 'inline' : 'attachment'}; ${fileParam(file.name, 'filename')}`,
    ...(file.contentId ? [`Content-ID: <${file.contentId}>`] : []),
  ],
  body: base64(file.bytes),
})

function multipart(subtype: string, parts: Node[]): Node {
  if (parts.length === 1) return parts[0]!
  const mark = boundary()
  const body = parts
    .map((part) => `--${mark}\r\n${part.head.join('\r\n')}\r\n\r\n${part.body}\r\n`)
    .join('')
  return {
    head: [`Content-Type: multipart/${subtype}; boundary="${mark}"`],
    body: `${body}--${mark}--`,
  }
}

/** the message as eml bytes */
export function writeEml(message: Message): Uint8Array {
  const bodies: Node[] = []
  if (message.text !== undefined) bodies.push(textPart('text/plain', message.text))
  if (message.html !== undefined)
    bodies.push(
      multipart('related', [
        textPart('text/html', message.html),
        ...message.inline.map((file) => filePart(file, true)),
      ]),
    )
  if (!bodies.length) bodies.push(textPart('text/plain', ''))
  const root = multipart('mixed', [
    multipart('alternative', bodies),
    ...message.attachments.map((file) => filePart(file, false)),
  ])
  const date = message.date || message.sent?.toUTCString()
  const head = [
    ...(message.from ? [`From: ${addresses(message.from)}`] : []),
    ...(message.to ? [`To: ${addresses(message.to)}`] : []),
    ...(message.cc ? [`Cc: ${addresses(message.cc)}`] : []),
    ...(message.subject ? [`Subject: ${unstructured(message.subject)}`] : []),
    ...(date ? [`Date: ${date}`] : []),
    'MIME-Version: 1.0',
    ...root.head,
  ]
  return new TextEncoder().encode(`${head.join('\r\n')}\r\n\r\n${root.body}\r\n`)
}
