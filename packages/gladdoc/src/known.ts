// SPDX-License-Identifier: Apache-2.0
// What a reader knows without being told: the relationship types and content types of the
// usual Word parts, so a .gladdoc written by hand (or by another program) may leave them out.

export { GLADDOC_MIMETYPE as MIMETYPE } from './sniff'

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
  commentsIds: 'http://schemas.microsoft.com/office/2016/09/relationships/commentsIds',
  commentsExtensible:
    'http://schemas.microsoft.com/office/2018/08/relationships/commentsExtensible',
  footnotes: OD + 'footnotes',
  endnotes: OD + 'endnotes',
  header: OD + 'header',
  footer: OD + 'footer',
  hyperlink: OD + 'hyperlink',
  image: OD + 'image',
  'core-properties': PK + 'core-properties',
  'extended-properties': OD + 'extended-properties',
}

/**
 * Namespace declarations a reader adds to a part whose root does not declare a prefix its
 * markup uses (a hand-written file, docs/format/gladdoc.md, Namespaces): the prefixes Word
 * writes, with the URIs Word writes for them.
 */
export const KNOWN_NAMESPACES: Readonly<Record<string, string>> = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
  w15: 'http://schemas.microsoft.com/office/word/2012/wordml',
  w16: 'http://schemas.microsoft.com/office/word/2018/wordml',
  w16cex: 'http://schemas.microsoft.com/office/word/2018/wordml/cex',
  w16cid: 'http://schemas.microsoft.com/office/word/2016/wordml/cid',
  w16du: 'http://schemas.microsoft.com/office/word/2023/wordml/word16du',
  w16sdtdh: 'http://schemas.microsoft.com/office/word/2020/wordml/sdtdatahash',
  w16se: 'http://schemas.microsoft.com/office/word/2015/wordml/symex',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  wp14: 'http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing',
  wpc: 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas',
  wpg: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
  wpi: 'http://schemas.microsoft.com/office/word/2010/wordprocessingInk',
  wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
  wne: 'http://schemas.microsoft.com/office/word/2006/wordml',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  a14: 'http://schemas.microsoft.com/office/drawing/2010/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  c: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
  dgm: 'http://schemas.openxmlformats.org/drawingml/2006/diagram',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  o: 'urn:schemas-microsoft-com:office:office',
  v: 'urn:schemas-microsoft-com:vml',
  w10: 'urn:schemas-microsoft-com:office:word',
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
  [/^word\/commentsIds\.xml$/, WML + 'commentsIds+xml'],
  [/^word\/commentsExtensible\.xml$/, WML + 'commentsExtensible+xml'],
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
