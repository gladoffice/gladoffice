// SPDX-License-Identifier: Apache-2.0
// The true time of a comment, beside the clock time in comments.xml (docs/spec/docs-review-ui.md):
// commentsIds.xml gives a comment's last paragraph a durable id, commentsExtensible.xml that id
// its time.
import type JSZip from 'jszip'
import type { CommentInfo } from '../types'

const MS = 'http://schemas.microsoft.com/office'
const IDS = {
  part: 'commentsIds',
  root: `w16cid:commentsIds xmlns:w16cid="${MS}/word/2016/wordml/cid"`,
  rel: `${MS}/2016/09/relationships/commentsIds`,
  entry: 'w16cid:commentId',
  key: 'w16cid:paraId',
  value: 'w16cid:durableId',
}
const TIMES = {
  part: 'commentsExtensible',
  root: `w16cex:commentsExtensible xmlns:w16cex="${MS}/word/2018/wordml/cex"`,
  rel: `${MS}/2018/08/relationships/commentsExtensible`,
  entry: 'w16cex:commentExtensible',
  key: 'w16cex:durableId',
  value: 'w16cex:dateUtc',
}

const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)`).exec(tag)?.[1]

async function valuesOf(zip: JSZip, { part, entry, key, value }: typeof IDS) {
  const xml = (await zip.file(`word/${part}.xml`)?.async('string')) ?? ''
  const tags = xml.match(new RegExp(`<${entry}\\s[^>]*>`, 'g')) ?? []
  return new Map(tags.map((tag) => [attr(tag, key)?.toUpperCase(), attr(tag, value)]))
}

export async function readCommentTimes(zip: JSZip, comments: CommentInfo[]): Promise<void> {
  const [ids, times] = [await valuesOf(zip, IDS), await valuesOf(zip, TIMES)]
  for (const comment of comments) {
    const id = comment.paraId && ids.get(comment.paraId.toUpperCase())
    const dateUtc = id && times.get(id.toUpperCase())
    if (dateUtc) comment.dateUtc = dateUtc
  }
}

/** Adds the times of the comments the opened file does not have; the entries it has stay as they are. */
export async function writeCommentTimes(
  out: JSZip,
  relsPath: string,
  comments: readonly CommentInfo[],
): Promise<void> {
  const xml = (await out.file('word/comments.xml')?.async('string')) ?? ''
  const ids = await valuesOf(out, IDS)
  const used = new Set([...ids.values()].map((id) => id?.toUpperCase()))
  const hex = (id: number) => id.toString(16).toUpperCase().padStart(8, '0')
  let [idTags, timeTags] = ['', '']
  for (const [comment] of xml.matchAll(/<w:comment\s[^>]*>[\s\S]*?<\/w:comment>/g)) {
    const own = attr(comment, 'w:id')
    const dateUtc = comments.find(({ id }) => id === own)?.dateUtc
    const paraId = attr(comment.slice(comment.lastIndexOf('<w:p ')), 'w14:paraId')?.toUpperCase()
    if (!dateUtc || !paraId || ids.has(paraId)) continue
    // of the paragraph's id, so that a save is repeatable
    let durable = parseInt(paraId, 16)
    while (used.has(hex(durable))) durable++
    used.add(hex(durable))
    idTags += `<${IDS.entry} ${IDS.key}="${paraId}" ${IDS.value}="${hex(durable)}"/>`
    timeTags += `<${TIMES.entry} ${TIMES.key}="${hex(durable)}" ${TIMES.value}="${dateUtc}"/>`
  }
  if (!idTags) return
  await addEntries(out, relsPath, IDS, idTags)
  await addEntries(out, relsPath, TIMES, timeTags)
}

async function addEntries(
  out: JSZip,
  relsPath: string,
  { part, root, rel }: typeof IDS,
  entries: string,
): Promise<void> {
  const insert = async (path: string, tag: string, added: string) => {
    const xml = await out.file(path)!.async('string')
    out.file(
      path,
      xml.replace(new RegExp(`</${tag}\\s*>`), (close) => added + close),
    )
  }
  const name = root.split(' ')[0]!
  const path = `word/${part}.xml`
  if (out.file(path)) return insert(path, name, entries)
  const prefix = name.split(':')[0]
  out.file(
    path,
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      `<${root} xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="${prefix}">${entries}</${name}>`,
  )
  const rels = await out.file(relsPath)!.async('string')
  const last = Math.max(0, ...[...rels.matchAll(/\sId="rId(\d+)"/g)].map((m) => Number(m[1])))
  await insert(
    relsPath,
    'Relationships',
    `<Relationship Id="rId${last + 1}" Type="${rel}" Target="${part}.xml"/>`,
  )
  const type = `application/vnd.openxmlformats-officedocument.wordprocessingml.${part}+xml`
  await insert(
    '[Content_Types].xml',
    'Types',
    `<Override PartName="/${path}" ContentType="${type}"/>`,
  )
}
