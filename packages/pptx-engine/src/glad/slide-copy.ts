// SPDX-License-Identifier: Apache-2.0
import { nextSlideId } from '../slide-ids'
import { addContentTypeOverride, appendRelationship } from '../part-registry'
import { ensureAuthor } from '../comments'
import { ensurePageMaster } from '../page-master'
import type { PackageArchive } from '../zip'

export interface SlideLinks {
  local?: boolean
  slide: string
  master?: string
  authors?: string
  classic?: Record<number, { name: string; initials: string }>
}

// Following a notes page back to its slide would copy the whole presentation graph.
export function slideTargets(archive: PackageArchive, links: SlideLinks, path: string) {
  const targets = new Map<string, string>()
  targets.set(links.slide, path)
  if (links.master)
    targets.set(links.master, links.local ? links.master : ensurePageMaster(archive, 'notes')!)
  return targets
}

export function copiedSlideXml(xml: string) {
  return xml.replace(
    /(<p14:creationId\b[^>]*\sval=")\d+/,
    (_, head) => head + crypto.getRandomValues(new Uint32Array(1))[0],
  )
}

const guid = () => `{${globalThis.crypto.randomUUID().toUpperCase()}}`
const authorTags = /<p188:author\s(?:[^>]*\/>|[^>]*>[\s\S]*?<\/p188:author>)/g
const attr = (tag: string, key: string) => new RegExp(`\\s${key}="([^"]*)"`).exec(tag)?.[1] ?? ''
function sameReviewer(a: string, b: string) {
  const user = attr(a, 'userId')
  return (
    user === attr(b, 'userId') &&
    (user ? attr(a, 'providerId') === attr(b, 'providerId') : attr(a, 'name') === attr(b, 'name'))
  )
}

function mergeAuthors(archive: PackageArchive, source: string, xml: string) {
  const path = 'ppt/authors.xml'
  const rel = 'http://schemas.microsoft.com/office/2018/10/relationships/authors'
  let table = archive.readText(path)
  if (!table) {
    table = source.replace(authorTags, '')
    addContentTypeOverride(archive, path, 'application/vnd.ms-powerpoint.authors+xml')
    appendRelationship(archive, 'ppt/presentation.xml', rel, 'authors.xml')
  }
  const ids = new Map<string, string>()
  for (const author of source.match(authorTags) ?? []) {
    const id = attr(author, 'id')
    if (!xml.includes(id)) continue
    const match = table.match(authorTags)?.find((other) => sameReviewer(author, other))
    if (match) ids.set(id, attr(match, 'id'))
    else {
      const next = table.includes(` id="${id}"`) ? guid() : id
      ids.set(id, next)
      table = table.replace('</p188:authorLst>', (end) => author.replace(id, () => next) + end)
    }
  }
  archive.entries.set(path, new TextEncoder().encode(table))
  return xml.replace(/="[^"]*\{[^"]*"/g, (value) =>
    value.replace(/\{[^{}]+\}/g, (id) => ids.get(id) ?? id),
  )
}

export function renewCommentIds(
  archive: PackageArchive,
  path: string,
  slidePath: string,
  links?: SlideLinks,
) {
  const xml = archive.readText(path)!
  const creation = /<p14:creationId\b[^>]*\sval="(\d+)"/.exec(archive.readText(slidePath)!)?.[1]
  const id = nextSlideId(archive.readText('ppt/presentation.xml')!)
  const copy = (links?.authors ? mergeAuthors(archive, links.authors, xml) : xml)
    .replace(/<p:cm\s[^>]*\bauthorId="(\d+)"[^>]*>/g, (tag, author) => {
      const person = links?.classic?.[Number(author)]
      const { authorId, nextIdx } = ensureAuthor(
        archive,
        person?.name ?? Number(author),
        person?.initials ?? '',
      )
      return tag
        .replace(/authorId="\d+"/, () => `authorId="${authorId}"`)
        .replace(/\bidx="\d+"/, () => `idx="${nextIdx}"`)
    })
    .replace(/(<\w+:(?:cm|reply)\b[^>]*?\sid=")\{[^"]+\}/g, (_, head) => head + guid())
    .replace(/<pc:sldMk\b[^>]*>/g, (tag) =>
      tag
        .replace(/ sldId="\d+"/, () => ` sldId="${id}"`)
        .replace(/ cId="\d+"/, '')
        .replace('<pc:sldMk', (start) => (creation ? `${start} cId="${creation}"` : start)),
    )
  archive.entries.set(path, new TextEncoder().encode(copy))
}
