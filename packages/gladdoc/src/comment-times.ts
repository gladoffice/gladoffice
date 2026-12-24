// SPDX-License-Identifier: Apache-2.0
// The true time of a comment (docs/format/gladdoc.md, normalisation 7). Word keeps it in two
// parts for all comments, which two branches that each add their first comment would both add
// to; here it stands on the comment.
import { KNOWN_NAMESPACES } from './known'
import { attr, el, kidsEl, setAttr, walk, type XEl } from './xml'

const TIME = 'w16du:dateUtc'
const IDS = 'word/commentsIds.xml'
const TIMES = 'word/commentsExtensible.xml'
export const TIME_PARTS = [IDS, TIMES]

export function lastParaId(e: XEl): string | undefined {
  let id: string | undefined
  walk(e, (x) => {
    if (x.name === 'w:p' && attr(x, 'w14:paraId')) id = attr(x, 'w14:paraId')!.toLowerCase()
  })
  return id
}

/** Moves the times onto the comments, if the two parts say no more than that: a durable id
 * Word gave a comment is not the id of its paragraph, and stays with its part. */
export function foldCommentTimes(parts: Map<string, XEl>): boolean {
  const [comments, ids, times] = ['word/comments.xml', IDS, TIMES].map((n) => parts.get(n))
  if (!comments || !ids || !times) return false
  const byPara = new Map(kidsEl(comments).map((c) => [lastParaId(c), c]))
  const named = new Set(
    kidsEl(ids).map((e) =>
      attr(e, 'w16cid:paraId') === attr(e, 'w16cid:durableId') ? attr(e, 'w16cid:paraId') : '',
    ),
  )
  const found = kidsEl(times).map((e) => {
    const id = attr(e, 'w16cex:durableId') ?? ''
    const plain = named.delete(id) && e.attrs.length === 2 && !e.kids.length
    return [plain && byPara.get(id.toLowerCase()), attr(e, 'w16cex:dateUtc')] as const
  })
  if (named.size || !found.every(([comment, time]) => comment && time)) return false
  for (const [comment, time] of found) setAttr(comment as XEl, TIME, time!)
  // a reader from before this leaves the time on the comment: a Word that does not know the
  // attribute must be told to pass over it
  for (const prefix of ['mc', 'w16du'])
    if (!attr(comments, `xmlns:${prefix}`))
      setAttr(comments, `xmlns:${prefix}`, KNOWN_NAMESPACES[prefix]!)
  const ignorable = (attr(comments, 'mc:Ignorable') ?? '').split(/\s+/).filter(Boolean)
  setAttr(comments, 'mc:Ignorable', [...new Set([...ignorable, 'w16du'])].join(' '))
  for (const part of TIME_PARTS) parts.delete(part)
  return true
}

/** The two parts again, as Docs writes them. */
export function unfoldCommentTimes(parts: Map<string, XEl>): void {
  if (TIME_PARTS.some((part) => parts.has(part))) return
  const ids: XEl[] = []
  const times: XEl[] = []
  for (const comment of kidsEl(parts.get('word/comments.xml') ?? el('x'))) {
    const time = attr(comment, TIME)
    const id = lastParaId(comment)?.toUpperCase()
    if (!time || !id) continue
    comment.attrs = comment.attrs.filter(([name]) => name !== TIME)
    ids.push(
      el('w16cid:commentId', [
        ['w16cid:paraId', id],
        ['w16cid:durableId', id],
      ]),
    )
    times.push(
      el('w16cex:commentExtensible', [
        ['w16cex:durableId', id],
        ['w16cex:dateUtc', time],
      ]),
    )
  }
  if (!ids.length) return
  parts.set(IDS, el('w16cid:commentsIds', [], ids))
  parts.set(TIMES, el('w16cex:commentsExtensible', [], times))
}
