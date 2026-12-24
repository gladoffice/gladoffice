// SPDX-License-Identifier: Apache-2.0
// The people named or marked in a picture, taken out of its XMP, IPTC and EXIF once the picture
// was cropped, turned or flipped (docs/spec/image-editor.md, What a file holds beside the picture).
import { concat } from '@gladoffice/platform/png'
import { viewOf } from './ifd'

/** every field that names or places people in the picture; one that is missing here stays */
const PEOPLE =
  /<(mwg-rs:Regions|MP:RegionInfo|acdsee-rs:Regions|Iptc4xmpExt:(?:ImageRegion|PersonInImage(?:WDetails)?)|(?:mediapro|expressionmedia):People|GettyImagesGIFT:Personality)\b[^>]*>[\s\S]*?<\/\1>/g
/** a name inside a region: Lightroom's and digiKam's, Windows', ACDSee's and IPTC's */
const NAME =
  /(?:mwg-rs:Name|MPReg:PersonDisplayName|acdsee-rs:Name)(?:=(["'])([\s\S]*?)\1|>([^<]*)<)|<rdf:li>([^<]*)</g
/** the keyword lists, where Lightroom, digiKam and Windows repeat the names of the regions */
const KEYWORDS =
  /<(dc:subject|lr:(?:hierarchical|weightedFlat)Subject|digiKam:TagsList|MicrosoftPhoto:LastKeyword(?:XMP|IPTC)|(?:mediapro|expressionmedia):CatalogSets)\b[^>]*>[\s\S]*?<\/\1>/g
/** ACDSee's and digiKam's tree of keywords: XML, escaped, in an attribute or an element */
const CATEGORIES = /acdsee:categories(?:=(["'])[\s\S]*?\1|>[^<]*<)/g

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name]!).trim()

/** a keyword, or a path of them (`People/Ada`, `People|Ada`), names one of `names` */
const isOf = (names: ReadonlySet<string>, keyword: string) =>
  keyword.split(/[/|]/).some((part) => names.has(part.trim()))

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
        list.replace(/<rdf:li>([^<]*)<\/rdf:li>/g, (item, word: string) =>
          isOf(names, plain(word)) ? '' : item,
        ),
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
    if (!isKeyword || !isOf(names, new TextDecoder().decode(b.subarray(at + 5, end))))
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
