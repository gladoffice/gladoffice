// SPDX-License-Identifier: Apache-2.0
/**
 * Outlook msg files (docs/spec/viewers.md, Email): a compound file, read with the `cfb`
 * reader the repository already uses for old Office files, holding MAPI property streams
 * (`__substg1.0_<id><type>`) and fixed-size properties (`__properties_version1.0`). A body
 * kept only as compressed RTF gives no text: the plain body is what Outlook stores beside
 * it in practice. DOM-free.
 */
// static: this module loads only with a msg file, and a bundle that splits the CommonJS cfb
// into a chunk of its own for a dynamic import gives only `default` (the CLI's, 2026-11-12)
import * as CFB from 'cfb'
import { decodeCharset, safeName, type Attachment, type Message } from './message'
import { writeEml } from './eml-write'

type Streams = Map<string, Uint8Array>

const PT_STRING8 = '001E'
const PT_UNICODE = '001F'
const PT_BINARY = '0102'
const PT_OBJECT = '000D'

/** a msg file as a message */
export async function parseMsg(bytes: Uint8Array): Promise<Message> {
  let container: ReturnType<typeof CFB.read>
  try {
    container = CFB.read(bytes, { type: 'array' })
  } catch (error) {
    throw new Error('This is not an Outlook message', { cause: error })
  }
  const streams: Streams = new Map()
  container.FullPaths.forEach((path, i) => {
    const entry = container.FileIndex[i]
    if (entry?.type === 2 && entry.content)
      streams.set(
        path.replace(/^Root Entry\//, ''),
        new Uint8Array(entry.content as ArrayLike<number>),
      )
  })
  if (![...streams.keys()].some((path) => path.startsWith('__substg1.0_')))
    throw new Error('This is not an Outlook message')
  return readMessage(streams, '', 32)
}

/** the streams of one storage, each property's stream by its 8-hex-digit tag */
function storage(streams: Streams, prefix: string): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  for (const [path, bytes] of streams) {
    if (!path.startsWith(prefix)) continue
    const rest = path.slice(prefix.length)
    const m = /^__substg1\.0_([0-9A-Fa-f]{8})$/.exec(rest)
    if (m) out.set(m[1]!.toUpperCase(), bytes)
  }
  return out
}

/** the fixed-size properties of a storage: 32-bit values by property id */
function fixed(streams: Streams, prefix: string, header: number): Map<number, DataView> {
  const out = new Map<number, DataView>()
  const bytes = streams.get(`${prefix}__properties_version1.0`)
  if (!bytes) return out
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = header; at + 16 <= bytes.length; at += 16)
    out.set(
      view.getUint32(at, true) >>> 16,
      new DataView(bytes.buffer, bytes.byteOffset + at + 8, 8),
    )
  return out
}

function reader(props: Map<string, Uint8Array>, codepage: string) {
  const string = (id: number): string | undefined => {
    const hex = id.toString(16).toUpperCase().padStart(4, '0')
    const unicode = props.get(hex + PT_UNICODE)
    if (unicode) return new TextDecoder('utf-16le').decode(unicode).replace(/\0+$/, '')
    const ansi = props.get(hex + PT_STRING8)
    if (ansi) return decodeCharset(ansi, codepage).replace(/\0+$/, '')
    return undefined
  }
  const binary = (id: number) =>
    props.get(id.toString(16).toUpperCase().padStart(4, '0') + PT_BINARY)
  return { string, binary }
}

const CODEPAGES: Record<number, string> = {
  65001: 'utf-8',
  20127: 'windows-1252',
  28591: 'iso-8859-1',
}
function codepageLabel(cp: number | undefined): string {
  if (!cp) return 'windows-1252'
  return (
    CODEPAGES[cp] ??
    (cp >= 1250 && cp <= 1258
      ? `windows-${cp}`
      : cp === 936
        ? 'gbk'
        : cp === 932
          ? 'shift_jis'
          : cp === 950
            ? 'big5'
            : cp === 949
              ? 'euc-kr'
              : 'windows-1252')
  )
}

function filetime(view: DataView | undefined): Date | undefined {
  if (!view) return undefined
  const ticks = view.getBigUint64(0, true)
  if (ticks === 0n) return undefined
  return new Date(Number((ticks - 116444736000000000n) / 10000n))
}

const address = (name: string | undefined, email: string | undefined) =>
  name && email && name !== email ? `${name} <${email}>` : (email ?? name ?? '')

async function readMessage(streams: Streams, prefix: string, header: number): Promise<Message> {
  const props = storage(streams, prefix)
  const values = fixed(streams, prefix, header)
  const cpid = values.get(0x3fde)?.getUint32(0, true) ?? values.get(0x3ffd)?.getUint32(0, true)
  const { string, binary } = reader(props, codepageLabel(cpid))
  const sent = filetime(values.get(0x0039)) ?? filetime(values.get(0x0e06))

  const to: string[] = []
  const cc: string[] = []
  const attachments: Attachment[] = []
  const inline: Attachment[] = []
  const subs = new Set<string>()
  for (const path of streams.keys()) {
    if (!path.startsWith(prefix)) continue
    const m = /^(__(?:recip|attach)_version1\.0_#[0-9A-Fa-f]{8})\//.exec(path.slice(prefix.length))
    if (m) subs.add(m[1]!)
  }
  for (const sub of [...subs].sort()) {
    const subPrefix = `${prefix}${sub}/`
    const subProps = storage(streams, subPrefix)
    const subValues = fixed(streams, subPrefix, 8)
    const read = reader(subProps, codepageLabel(cpid))
    if (sub.startsWith('__recip')) {
      const email = read.string(0x39fe) ?? read.string(0x3003)
      const entry = address(read.string(0x3001), email)
      const kind = subValues.get(0x0c15)?.getUint32(0, true) ?? 1
      if (kind === 1) to.push(entry)
      else if (kind === 2) cc.push(entry)
      continue
    }
    const method = subValues.get(0x3705)?.getUint32(0, true)
    const name = read.string(0x3707) ?? read.string(0x3704) ?? read.string(0x3001)
    let bytes = read.binary(0x3701)
    let mimeType = read.string(0x370e) ?? 'application/octet-stream'
    let fileName = name
    const embedded = `${subPrefix}__substg1.0_3701${PT_OBJECT}/`
    if (method === 5 || [...streams.keys()].some((p) => p.startsWith(embedded))) {
      // an attached message becomes an eml
      const inner = await readMessage(streams, embedded, 24)
      bytes = writeEml(inner)
      mimeType = 'message/rfc822'
      fileName = `${name ?? (inner.subject || 'message')}.eml`
    }
    if (!bytes) continue
    const contentId = read.string(0x3712)
    const attachment: Attachment = {
      name: safeName(fileName ?? `attachment-${attachments.length + inline.length + 1}`),
      mimeType,
      bytes,
      ...(contentId ? { contentId } : {}),
    }
    const hidden = subValues.get(0x7ffe)?.getUint32(0, true)
    if (contentId && hidden) inline.push(attachment)
    else attachments.push(attachment)
  }

  const htmlBytes = binary(0x1013)
  const html = htmlBytes ? decodeCharset(htmlBytes, codepageLabel(cpid)) : string(0x1013)
  const text = string(0x1000)
  const fromEmail = string(0x5d01) ?? string(0x0c1f) ?? string(0x0065)
  const message: Message = {
    subject: string(0x0037) ?? '',
    from: address(string(0x0c1a) ?? string(0x0042), fromEmail),
    to: to.length ? to.join(', ') : (string(0x0e04) ?? ''),
    cc: cc.length ? cc.join(', ') : (string(0x0e03) ?? ''),
    date: sent ? sent.toUTCString() : '',
    attachments,
    inline,
  }
  if (sent) message.sent = sent
  if (text !== undefined) message.text = text
  if (html !== undefined) message.html = html.replace(/\0+$/, '')
  // a picture the HTML names by cid is inline even when Outlook did not hide it
  if (message.html)
    for (const attachment of [...attachments])
      if (attachment.contentId && message.html.includes(`cid:${attachment.contentId}`)) {
        attachments.splice(attachments.indexOf(attachment), 1)
        inline.push(attachment)
      }
  return message
}
