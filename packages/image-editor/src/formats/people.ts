// SPDX-License-Identifier: Apache-2.0
// The people named or marked in a picture, taken out of its XMP, IPTC and EXIF once the picture
// was cropped, turned or flipped (docs/spec/image-editor.md, What a file holds beside the picture).
import { concat } from '@gladoffice/platform/png'
import { viewOf } from './ifd'

/** every field that names or places people in the picture; one that is missing here stays */
const PEOPLE =
  /<(mwg-rs:Regions|MP:RegionInfo|acdsee-rs:Regions|Iptc4xmpExt:(?:ImageRegion|PersonInImage(?:WDetails)?)|(?:mediapro|expressionmedia):People|GettyImagesGIFT:Personality)\b[^>]*>[\s\S]*?<\/\1>/g
/** a text's language, which any XMP text may have */
const LANG = String.raw`(?:\s+xml:lang=(?:"[^"]*"|'[^']*'))?\s*`
const ITEM = new RegExp(`<rdf:li${LANG}>([^<]*)</rdf:li>`, 'g')
/** a name inside a region: Lightroom's and digiKam's, Windows', ACDSee's and IPTC's */
const NAME = new RegExp(
  String.raw`(?:mwg-rs:Name|MPReg:PersonDisplayName|acdsee-rs:Name)(?:=(["'])([\s\S]*?)\1|${LANG}>([^<]*)<)|<rdf:li${LANG}>([^<]*)<`,
  'g',
)
/** the keyword lists, where Lightroom, digiKam and Windows repeat the names of the regions */
const KEYWORDS =
  /<(dc:subject|lr:(?:hierarchical|weightedFlat)Subject|digiKam:TagsList|MicrosoftPhoto:LastKeyword(?:XMP|IPTC)|(?:mediapro|expressionmedia):CatalogSets)\b[^>]*>[\s\S]*?<\/\1>/g
/** ACDSee's and digiKam's tree of keywords: XML, escaped, in an attribute or an element */
const CATEGORIES = /acdsee:categories(?:=(["'])[\s\S]*?\1|>[^<]*<)/g

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (s: string) =>
  s
    .replace(/&(?:#x([\da-f]{1,5})|#(\d{1,6})|(\w+));/gi, (all, hex, decimal, name: string) =>
      name
        ? (ENTITIES[name] ?? all)
        : String.fromCodePoint(parseInt(hex ?? decimal, hex ? 16 : 10)),
    )
    .trim()

/** a keyword, or the end of a path of them (`People/Ada`, `People|Ada`), is one of `names` */
const isOf = (names: ReadonlySet<string>, keyword: string, cut = false) => {
  const word = keyword.trim()
  const last = word.split(/[/|]/).at(-1)!.trim()
  if (names.has(word) || names.has(last)) return true
  return cut && !!last && [...names].some((name) => name.startsWith(last))
}

/** IPTC holds this many bytes of a keyword; a longer one was cut, at a character or in one */
const IPTC_MOST = 64
/** an IPTC text, which is UTF-8 or, in older files, seldom says what it is */
function iptcText(b: Uint8Array): string {
  const utf8 = (part?: { stream: boolean }) =>
    new TextDecoder('utf-8', { fatal: true }).decode(b, part)
  try {
    return utf8()
  } catch {
    try {
      // without the character that was cut
      if (b.length > IPTC_MOST - 4) return utf8({ stream: true })
    } catch {
      // not UTF-8
    }
    return new TextDecoder('windows-1252').decode(b)
  }
}

/**
 * `xml` without the people, and the `names` its regions had: a keyword is one of theirs only
 * then, as nothing else tells a person's keyword from another
 */
export function withoutPeople(xml: string): { xml: string; names: Set<string> } {
  const names = new Set<string>()
  const rest = xml.replace(PEOPLE, (block, field: string) => {
    if (field.includes('Region'))
      for (const m of block.matchAll(NAME)) names.add(plain(m[2] ?? m[3] ?? m[4]!))
    return ''
  })
  names.delete('')
  if (!names.size) return { xml: rest, names }
  return {
    names,
    xml: rest
      .replace(KEYWORDS, (list) =>
        list.replace(ITEM, (item, word: string) => (isOf(names, plain(word)) ? '' : item)),
      )
      .replace(CATEGORIES, (tree) =>
        tree.replace(/(&gt;|>)([^<>]*?)(?=&lt;)/g, (item, open: string, word: string) =>
          // escaped twice: once in the tree, once in the XMP
          names.has(plain(plain(word))) ? open : item,
        ),
      ),
  }
}

/** IPTC without the keywords (2:25) that name one of `names` */
export function iptcWithout(b: Uint8Array, names: ReadonlySet<string>): Uint8Array {
  if (!names.size) return b
  const kept: Uint8Array[] = []
  let at = 0
  // a data set: 0x1C, record, number, a length of two bytes (more is said by its top bit)
  while (at + 5 <= b.length && b[at] === 0x1c) {
    const length = viewOf(b).getUint16(at + 3)
    if (length & 0x8000) break
    const end = at + 5 + length
    const isKeyword = b[at + 1] === 2 && b[at + 2] === 25
    if (!isKeyword || !isOf(names, iptcText(b.subarray(at + 5, end)), length > IPTC_MOST - 4))
      kept.push(b.subarray(at, end))
    at = end
  }
  return concat([...kept, b.subarray(at)])
}

/** Windows' keywords in an EXIF (UTF-16, parted by `;`) without those that name one of `names`, in place */
export function dropKeywords(field: Uint8Array, names: ReadonlySet<string>): void {
  if (!names.size) return
  const words = new TextDecoder('utf-16le').decode(field).replace(/\0+$/, '').split(';')
  const kept = words.filter((word) => !isOf(names, word)).join(';')
  field.fill(0)
  for (let i = 0; i < kept.length; i++) viewOf(field).setUint16(i * 2, kept.charCodeAt(i), true)
}
