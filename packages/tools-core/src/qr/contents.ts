// SPDX-License-Identifier: Apache-2.0
// What the text of a QR code says (docs/spec/tools.md, QR code): a web address, a Wi-Fi network, a
// contact, or only text. Written as phones read it, and read as other makers write it.

/** the network's kind, as Wi-Fi codes name it: `WPA` stands for WPA2 and WPA3 too */
export type WifiSecurity = 'WPA' | 'WEP' | 'nopass'

export interface Wifi {
  name: string
  password: string
  security: WifiSecurity
  hidden: boolean
}

export interface Contact {
  firstName: string
  lastName: string
  phone: string
  email: string
  organization: string
  website: string
}

export type ContactField =
  'name' | 'organization' | 'job' | 'phone' | 'email' | 'address' | 'website' | 'birthday' | 'note'

export type QrContents =
  | { kind: 'text' }
  /** `host` is where the address really leads, whatever stands before or after it */
  | { kind: 'link'; url: string; host: string }
  | ({ kind: 'wifi' } & Wifi)
  | { kind: 'contact'; fields: { field: ContactField; value: string }[] }

export function wifiText({ name, password, security, hidden }: Wifi): string {
  const escaped = (value: string) => value.replace(/[\\;,:"]/g, '\\$&')
  const key = security === 'nopass' ? '' : `P:${escaped(password)};`
  return `WIFI:T:${security};S:${escaped(name)};${key}${hidden ? 'H:true;' : ''};`
}

const EAST_ASIAN = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー々]+$/u

/** a contact as vCard 3.0, which iPhones and Android phones both read; blank fields are left out */
export function contactText(contact: Contact): string {
  const escaped = (value: string) =>
    value.trim() && value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
  const [first, last] = [escaped(contact.firstName), escaped(contact.lastName)]
  const full = EAST_ASIAN.test(last + first)
    ? last + first
    : [first, last].filter(Boolean).join(' ')
  const lines = [
    ['N', first || last ? `${last};${first};;;` : ''],
    // a card without a name is called after its organization
    ['FN', full || escaped(contact.organization)],
    ['ORG', escaped(contact.organization)],
    ['TEL;TYPE=CELL', escaped(contact.phone)],
    ['EMAIL', escaped(contact.email)],
    ['URL', contact.website.trim() && contact.website],
  ]
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    ...lines.filter(([, value]) => value).map((line) => line.join(':')),
    'END:VCARD',
  ].join('\r\n')
}

/** `text` cut at each `mark` that has no backslash before it */
const cut = (text: string, mark: string): string[] =>
  (text.match(new RegExp(`(?:\\\\[^]|[^\\\\${mark}])+|${mark}`, 'g')) ?? []).reduce<string[]>(
    (parts, piece) => {
      if (piece === mark) parts.push('')
      else parts[parts.length - 1] += piece
      return parts
    },
    [''],
  )
const plain = (value: string): string =>
  value.replace(/\\([^])/g, (_, char: string) => (/n/i.test(char) ? '\n' : char))

/** `KEY:value;` after `KEY:value;`, as Wi-Fi codes and MECARD have it */
const pairs = (body: string): [key: string, value: string][] =>
  cut(body, ';').flatMap((part) => {
    const at = part.indexOf(':')
    return at > 0 ? [[part.slice(0, at).toUpperCase(), part.slice(at + 1)]] : []
  })

function readWifi(text: string): QrContents | undefined {
  // a backslash in a network's name or password stands before a mark only, never for a line
  const found = new Map(
    pairs(text.slice(5)).map(([key, value]) => [key, value.replace(/\\([^])/g, '$1')]),
  )
  const name = found.get('S')
  if (!name) return undefined
  const password = found.get('P') ?? ''
  const type = found.get('T')?.toUpperCase() ?? ''
  const open = type === 'NOPASS' || (!type && !password)
  const security = open ? 'nopass' : type === 'WEP' ? 'WEP' : 'WPA'
  return { kind: 'wifi', name, password, security, hidden: /^true$/i.test(found.get('H') ?? '') }
}

const FIELDS: Record<string, ContactField> = {
  FN: 'name',
  N: 'name',
  ORG: 'organization',
  TITLE: 'job',
  TEL: 'phone',
  EMAIL: 'email',
  ADR: 'address',
  URL: 'website',
  BDAY: 'birthday',
  NOTE: 'note',
}
const ORDER = [...new Set(Object.values(FIELDS))]

/** the parts of a name, an address or an organization as one line */
const joined = (value: string, by: string, between: string): string =>
  cut(value, by)
    .map((part) => plain(part).trim())
    .filter(Boolean)
    .join(between)

/** `Last;First;Middle;Prefix;Suffix` as it is said */
function nameOf(value: string, by: string): string {
  const [last = '', first = '', middle = '', prefix = '', suffix = ''] = cut(value, by).map(
    (part) => plain(part).trim(),
  )
  if (EAST_ASIAN.test(last + first)) return last + first
  return [prefix, first, middle, last, suffix].filter(Boolean).join(' ')
}

/** the bytes of `=E4=BD=A0`, which vCard 2.1 writes for what is not ASCII */
function unquoted(value: string, charset: string): string {
  const bytes = [...value.matchAll(/=([0-9A-F]{2})|([^])/gi)].map(([, hex, char]) =>
    hex ? parseInt(hex, 16) : char!.charCodeAt(0),
  )
  try {
    return new TextDecoder(charset).decode(new Uint8Array(bytes))
  } catch {
    return value
  }
}

const asContact = (found: [ContactField, string][]): QrContents | undefined => {
  const fields = ORDER.flatMap((field) => {
    const values = found.filter(([name, value]) => name === field && value)
    // FN and N say the same name
    return (field === 'name' ? values.slice(0, 1) : values).map(([, value]) => ({ field, value }))
  })
  return fields.length ? { kind: 'contact', fields } : undefined
}

function readVcard(text: string): QrContents | undefined {
  const lines = text
    // an equals sign at a line's end goes on in the next one of a quoted value alone
    .replace(/^[^:\r\n]*QUOTED-PRINTABLE[^:\r\n]*:(?:.*=\r?\n)+/gim, (lines) =>
      lines.replace(/=\r?\n/g, ''),
    )
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/)
  // the name as its owner writes it goes before the one put together from its parts
  const isFull = (line: string) => /^(?:[\w-]+\.)?FN[;:]/i.test(line)
  lines.sort((a, b) => Number(isFull(b)) - Number(isFull(a)))
  const found = lines.flatMap((line): [ContactField, string][] => {
    const [, key, options = '', raw = ''] =
      /^(?:[\w-]+\.)?([\w-]+)((?:;[^:]*)?):(.*)$/.exec(line) ?? []
    const field = FIELDS[key?.toUpperCase() ?? '']
    if (!field) return []
    const value = /QUOTED-PRINTABLE/i.test(options)
      ? unquoted(raw, /CHARSET=([\w-]+)/i.exec(options)?.[1] ?? 'utf-8')
      : raw
    if (key!.toUpperCase() === 'N') return [[field, nameOf(value, ';')]]
    if (field === 'address') return [[field, joined(value, ';', ', ')]]
    if (field === 'organization') return [[field, joined(value, ';', ', ')]]
    return [[field, plain(value).trim().replace(/^tel:/i, '')]]
  })
  return asContact(found)
}

function readMecard(text: string): QrContents | undefined {
  const found = pairs(text.slice(7)).flatMap(([key, value]): [ContactField, string][] => {
    const field = FIELDS[key]
    if (!field) return []
    if (field === 'name') return [[field, nameOf(value, ',')]]
    return [[field, field === 'address' ? joined(value, ',', ', ') : plain(value).trim()]]
  })
  return asContact(found)
}

/** the address a text is, when a browser can open it */
export function webAddress(text: string): { url: string; host: string } | undefined {
  const address = text.trim()
  if (/\s/.test(address)) return undefined
  const url = /^www\.[^/]+\./i.test(address) ? `https://${address}` : address
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return undefined
  return { url, host: new URL(url).host }
}

export function readQrText(text: string): QrContents {
  const link = webAddress(text)
  if (link) return { kind: 'link', ...link }
  const found = /^WIFI:/i.test(text)
    ? readWifi(text)
    : /^MECARD:/i.test(text)
      ? readMecard(text)
      : /^\s*BEGIN:VCARD/i.test(text)
        ? readVcard(text)
        : undefined
  return found ?? { kind: 'text' }
}
