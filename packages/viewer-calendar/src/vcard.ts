// SPDX-License-Identifier: Apache-2.0
/**
 * Our own vCard reader (2.1, 3.0 and 4.0; docs/spec/viewers.md, Calendar and contacts):
 * names, phones, emails, addresses, organisations, titles, birthdays, notes and photos.
 * Quoted-printable 2.1 values decode in their `CHARSET`; a photo is kept only when the
 * card holds it (a photo on another site is never fetched). DOM-free.
 */
import { contentLines, param, splitEscaped, unescapeText, type ContentLine } from './lines'

export interface Typed {
  value: string
  types: string[]
}

export interface Contact {
  name: string
  org: string
  title: string
  phones: Typed[]
  emails: Typed[]
  addresses: Typed[]
  urls: string[]
  birthday: string
  note: string
  /** a data URL */
  photo?: string
}

function qpBytes(text: string): Uint8Array {
  const bytes: number[] = []
  for (let i = 0; i < text.length; i++) {
    const hex = text[i] === '=' ? /^[0-9A-Fa-f]{2}/.exec(text.slice(i + 1, i + 3)) : null
    if (hex) {
      bytes.push(parseInt(hex[0], 16))
      i += 2
    } else if (text[i] !== '=') bytes.push(text.charCodeAt(i) & 0xff)
  }
  return new Uint8Array(bytes)
}

/** the line's value with its 2.1 quoted-printable encoding undone */
function rawValue(line: ContentLine): string {
  if (param(line, 'ENCODING')?.toUpperCase() !== 'QUOTED-PRINTABLE') return line.value
  // the text after a soft break is already joined; its bytes are UTF-8 unless a charset says
  const bytes = qpBytes(line.value)
  const charset = param(line, 'CHARSET') ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function types(line: ContentLine): string[] {
  return (line.params.get('TYPE') ?? [])
    .map((t) => t.toLowerCase())
    .filter((t) => t !== 'internet' && t !== 'pref')
}

function photoOf(line: ContentLine): string | undefined {
  const value = line.value.trim()
  if (/^data:image\/[\w.+-]+;base64,/i.test(value)) return value.replace(/\s/g, '')
  const encoding = param(line, 'ENCODING')?.toUpperCase()
  if (encoding !== 'B' && encoding !== 'BASE64') return undefined
  const type = (param(line, 'TYPE') ?? param(line, 'MEDIATYPE') ?? 'jpeg')
    .toLowerCase()
    .replace(/^image\//, '')
  return `data:image/${type === 'jpg' ? 'jpeg' : type};base64,${value.replace(/\s/g, '')}`
}

/** the contacts of a vcf file */
export function parseVcf(text: string): Contact[] {
  const contacts: Contact[] = []
  let lines: ContentLine[] | null = null
  for (const line of contentLines(text)) {
    if (line.name === 'BEGIN' && line.value.trim().toUpperCase() === 'VCARD') lines = []
    else if (line.name === 'END' && line.value.trim().toUpperCase() === 'VCARD' && lines) {
      contacts.push(readCard(lines))
      lines = null
    } else lines?.push(line)
  }
  return contacts
}

function readCard(lines: ContentLine[]): Contact {
  const first = (name: string) => lines.find((l) => l.name === name)
  const text = (name: string) => {
    const line = first(name)
    return line ? unescapeText(rawValue(line)).trim() : ''
  }
  const parts = (line: ContentLine) => splitEscaped(rawValue(line), ';').map((p) => p.trim())
  const typed = (name: string, value: (line: ContentLine) => string) =>
    lines
      .filter((l) => l.name === name)
      .map((l) => ({ value: value(l), types: types(l) }))
      .filter((t) => t.value)

  let name = text('FN')
  const n = first('N')
  if (!name && n) {
    const [family = '', given = '', additional = '', prefix = '', suffix = ''] = parts(n)
    name = [prefix, given, additional, family, suffix].filter(Boolean).join(' ')
  }
  const photoLine = first('PHOTO')
  const photo = photoLine && photoOf(photoLine)
  const contact: Contact = {
    name: name || text('NICKNAME') || text('EMAIL') || text('ORG'),
    org: (first('ORG') ? parts(first('ORG')!) : []).filter(Boolean).join(', '),
    title: text('TITLE') || text('ROLE'),
    phones: typed('TEL', (l) => unescapeText(rawValue(l)).trim().replace(/^tel:/i, '')),
    emails: typed('EMAIL', (l) => unescapeText(rawValue(l)).trim()),
    addresses: typed('ADR', (l) => {
      // post office box; extended; street; locality; region; postal code; country
      const [box = '', extended = '', ...rest] = parts(l)
      return [rest[0], extended, box, ...rest.slice(1)].filter(Boolean).join(', ')
    }),
    urls: lines.filter((l) => l.name === 'URL').map((l) => unescapeText(rawValue(l)).trim()),
    birthday: text('BDAY'),
    note: text('NOTE'),
  }
  if (photo) contact.photo = photo
  return contact
}
