// SPDX-License-Identifier: Apache-2.0
// What a reader knows without being told: the relationship types and content types of the
// usual Word parts, so a .gladdoc written by hand (or by another program) may leave them out.

export const MIMETYPE = 'application/vnd.gladoffice.document+zip'

const OD = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const PK = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/'

/** short relationship names a reader resolves when `relTypes` does not list them */
export const KNOWN_REL_TYPES: Readonly<Record<string, string>> = {
  officeDocument: OD + 'officeDocument',
  styles: OD + 'styles',
  numbering: OD + 'numbering',
  settings: OD + 'settings',
  webSettings: OD + 'webSettings',
  fontTable: OD + 'fontTable',
  theme: OD + 'theme',
  comments: OD + 'comments',
  commentsExtended: 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended',
  footnotes: OD + 'footnotes',
  endnotes: OD + 'endnotes',
  header: OD + 'header',
  footer: OD + 'footer',
  hyperlink: OD + 'hyperlink',
  image: OD + 'image',
  'core-properties': PK + 'core-properties',
  'extended-properties': OD + 'extended-properties',
}

const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'

/** content types of the parts a decoder adds an Override for when none is given */
export const KNOWN_PART_TYPES: readonly [RegExp, string][] = [
  [/^word\/document\.xml$/, WML + 'document.main+xml'],
  [/^word\/styles\.xml$/, WML + 'styles+xml'],
  [/^word\/numbering\.xml$/, WML + 'numbering+xml'],
  [/^word\/settings\.xml$/, WML + 'settings+xml'],
  [/^word\/webSettings\.xml$/, WML + 'webSettings+xml'],
  [/^word\/fontTable\.xml$/, WML + 'fontTable+xml'],
  [/^word\/comments\.xml$/, WML + 'comments+xml'],
  [/^word\/commentsExtended\.xml$/, WML + 'commentsExtended+xml'],
  [/^word\/footnotes\.xml$/, WML + 'footnotes+xml'],
  [/^word\/endnotes\.xml$/, WML + 'endnotes+xml'],
  [/^word\/header\d*\.xml$/, WML + 'header+xml'],
  [/^word\/footer\d*\.xml$/, WML + 'footer+xml'],
  [/^word\/theme\/theme\d*\.xml$/, 'application/vnd.openxmlformats-officedocument.theme+xml'],
  [/^docProps\/core\.xml$/, 'application/vnd.openxmlformats-package.core-properties+xml'],
  [/^docProps\/app\.xml$/, 'application/vnd.openxmlformats-officedocument.extended-properties+xml'],
]

/** media extensions and their content type, for the Default a decoder adds when none is given */
export const MEDIA_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  emf: 'image/x-emf',
  wmf: 'image/x-wmf',
  bin: 'application/vnd.openxmlformats-officedocument.oleObject',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  odttf: 'application/vnd.openxmlformats-officedocument.obfuscatedFont',
}

/** media formats that are compressed already: stored, not deflated, in the ZIP form */
export const STORED_EXTENSIONS: ReadonlySet<string> = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'mp3',
  'm4a',
  'mp4',
  'webm',
  'mov',
  'ogg',
  'opus',
  'flac',
  'docx',
  'xlsx',
  'pptx',
  'zip',
  'glb',
])
