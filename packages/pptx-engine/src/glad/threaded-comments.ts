// SPDX-License-Identifier: Apache-2.0
import { unescapeXml } from '../notes'
import { resolveTarget, type PackageArchive } from '../zip'

const COMMENTS_REL = /\/office\/2018\/10\/relationships\/comments$/

interface Said {
  author: string
  /** as the file has it: PowerPoint names no time zone */
  at: string
  text: string
}

/** a comment thread of PowerPoint 365 */
export interface CommentThread extends Said {
  resolved: boolean
  replies: Said[]
  /** the `cNvPr` id of the shape it is on, when it is on one */
  shape?: number
  /** EMU from the corner of that shape, or of the slide */
  pos?: { x: number; y: number }
}

/** The part with a slide's comment threads, or null. */
export function threadsPart(archive: PackageArchive, slidePath: string): string | null {
  for (const rel of archive.readRels(slidePath).values())
    if (COMMENTS_REL.test(rel.type)) return resolveTarget(slidePath, rel.target)
  return null
}

const attr = (tag: string, key: string) =>
  unescapeXml(new RegExp(`\\s${key}="([^"]*)"`).exec(tag)?.[1] ?? '')

const each = (xml: string, name: string) =>
  [
    ...xml.matchAll(
      new RegExp(`<(\\w+):${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</\\1:${name}>)`, 'g'),
    ),
  ].map((m) => ({ tag: m[2]!, inner: m[3] ?? '' }))

function textOf(xml: string): string {
  const body = each(xml, 'txBody')[0]?.inner ?? ''
  let out = ''
  for (const m of body.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>|<a:br\b|<\/a:p>|<a:p\/>/g))
    out += m[1] === undefined ? '\n' : unescapeXml(m[1])
  return out.replace(/\n$/, '')
}

/** The comment threads PowerPoint 365 keeps for a slide, in the file's order. */
export function getCommentThreads(archive: PackageArchive, slidePath: string): CommentThread[] {
  const part = threadsPart(archive, slidePath)
  const xml = (part && archive.readText(part)) || ''
  if (!xml) return []
  const authors = new Map(
    each(archive.readText('ppt/authors.xml') ?? '', 'author').map(({ tag }) => [
      attr(tag, 'id').toLowerCase(),
      attr(tag, 'name'),
    ]),
  )
  const said = (tag: string, inner: string): Said => ({
    author: authors.get(attr(tag, 'authorId').toLowerCase()) || 'Unknown author',
    at: attr(tag, 'created'),
    text: textOf(inner),
  })
  return each(xml, 'cm').map(({ tag, inner }) => {
    const list = each(inner, 'replyLst')[0]?.inner ?? ''
    const own = inner.replace(list, '')
    const shape = /<ac:\w+Mk\b[^>]*\sid="(\d+)"/.exec(own)?.[1]
    const pos = /<\w+:pos\b[^>]*>/.exec(own)?.[0]
    return {
      ...said(tag, own),
      resolved: /^(resolved|closed)$/.test(attr(tag, 'status')),
      replies: each(list, 'reply').map((r) => said(r.tag, r.inner)),
      ...(shape ? { shape: Number(shape) } : {}),
      ...(pos ? { pos: { x: Number(attr(pos, 'x')), y: Number(attr(pos, 'y')) } } : {}),
    }
  })
}
