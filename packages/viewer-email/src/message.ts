// SPDX-License-Identifier: Apache-2.0
/** A message as the Email viewer shows it, whether it came from an eml or a msg file. */
import type { OfficeFile } from '@gladoffice/platform'

export interface Attachment {
  name: string
  mimeType: string
  bytes: Uint8Array
  /** the `Content-ID` without its angle brackets, for `cid:` pictures */
  contentId?: string
}

export interface Message {
  subject: string
  from: string
  to: string
  cc: string
  /** the Date header as written */
  date: string
  /** the time it was sent, when the Date header can be read */
  sent?: Date
  /** the plain-text body */
  text?: string
  /** the HTML body, unsanitized */
  html?: string
  /** files the sender attached, in order */
  attachments: Attachment[]
  /** pictures the HTML body shows through `cid:` (not listed as attachments) */
  inline: Attachment[]
}

/** the Content-ID a `cid:` address names, as `contentId` holds it in lower case; else undefined */
export function cidOf(address: string): string | undefined {
  const cid = /^\s*cid:(.*)$/i.exec(address)
  if (!cid) return undefined
  try {
    return decodeURIComponent(cid[1]!.trim()).replace(/^<|>$/g, '').toLowerCase()
  } catch {
    return undefined
  }
}

/** whether the plain body has text: an automated mail's blank plain version gives way to its HTML */
export const hasPlainBody = (message: Message): boolean => !!message.text?.trim()

/** an attachment as a file to open or save, dated when the message was sent */
export const attachmentFile = (message: Message, attachment: Attachment): OfficeFile => ({
  id: crypto.randomUUID(),
  name: attachment.name,
  bytes: attachment.bytes.slice(),
  mimeType: attachment.mimeType,
  lastModified: message.sent?.getTime() ?? Date.now(),
})

/** the date as the reader's language writes it */
export function formatDate(message: Message, lang: string): string {
  if (!message.sent) return message.date
  return new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeStyle: 'short' }).format(
    message.sent,
  )
}

/** bytes as a string of one char per byte (latin1, exact for every byte) */
export function binaryString(bytes: Uint8Array): string {
  // spread, in larger steps and added up, a message with a 40 MB attachment took 4 s
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 0x2000)
    parts.push(
      String.fromCharCode.apply(null, bytes.subarray(i, i + 0x2000) as unknown as number[]),
    )
  return parts.join('')
}

/** the bytes of a one-char-per-byte string */
export function stringBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff
  return bytes
}

/** text in `charset`; an unknown charset reads as Windows-1252 */
export function decodeCharset(bytes: Uint8Array, charset = 'utf-8'): string {
  const label = charset.trim().toLowerCase() || 'utf-8'
  try {
    return new TextDecoder(
      label === 'us-ascii' || label === 'ascii' ? 'windows-1252' : label,
    ).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** a file name with nothing that could leave a folder or upset a file system */
export function safeName(name: string, fallback = 'attachment'): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').replace(/^[.\s]+|[.\s]+$/g, '')
  return clean || fallback
}
