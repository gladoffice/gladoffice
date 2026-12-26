// SPDX-License-Identifier: Apache-2.0
import { escapeXmlText } from '../xml-utils'
import { pairedBookmarks } from './markers'
import { joinedParagraph } from './paragraph-merge'

type ParaSlice = { start: number; end: number; xml: string }

export const plainParagraph = (text: string) =>
  text === ''
    ? '<w:p/>'
    : `<w:p><w:r><w:t xml:space="preserve">${escapeXmlText(text)}</w:t></w:r></w:p>`

/**
 * The entry with `newTexts` as its paragraphs when their number changed: the first new
 * paragraph is the old first one (it carries the note's reference mark), the rest are
 * matched in order (the longest run of equal texts, the paragraphs between paired off).
 * `patch` rewrites the text of one old paragraph.
 */
export function realignParagraphs(
  entryXml: string,
  paras: ParaSlice[],
  oldTexts: string[],
  newTexts: string[],
  patch: (from: number, text: string) => string,
): string | null {
  // only paragraphs (and white space) between the first and the last: no table to lose
  for (let i = 1; i < paras.length; i++)
    if (entryXml.slice(paras[i - 1].end, paras[i].start).trim()) return null
  const n = oldTexts.length
  const m = newTexts.length
  // longest common subsequence of equal texts over old[1..] and new[1..]
  const lcs = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 1; i--)
    for (let j = m - 1; j >= 1; j--)
      lcs[i][j] =
        oldTexts[i] === newTexts[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const matches: Array<[number, number]> = [[0, 0]]
  for (let i = 1, j = 1; i < n && j < m;) {
    if (oldTexts[i] === newTexts[j]) matches.push([i++, j++])
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++
    else j++
  }
  matches.push([n, m])
  const source = new Array<number>(m).fill(-1)
  for (let k = 0; k < matches.length - 1; k++) {
    const [oi, nj] = matches[k]
    if (nj < m) source[nj] = oi
    // the unmatched paragraphs up to the next match pair off in order
    const [oEnd, nEnd] = matches[k + 1]
    for (let i = oi + 1, j = nj + 1; i < oEnd && j < nEnd; i++, j++) source[j] = i
  }
  const paragraph = (k: number): string => {
    const text = newTexts[k]
    const from = source[k]
    if (from < 0) return plainParagraph(text)
    if (oldTexts[from] === text) return paras[from].xml
    const end = k + 1 === m ? n : source[k + 1]
    if (end > from + 1 && text.startsWith(oldTexts[from])) {
      const tail = oldTexts[end - 1]
      if (text.endsWith(tail) && paras.slice(from, end).some((p) => p.xml.includes('<w:fld'))) {
        const lines = [paras[from].xml]
        let at = oldTexts[from].length
        for (let i = from + 1; i < end; i++) {
          const next = i === end - 1 ? text.length - tail.length : text.indexOf(oldTexts[i], at)
          if (next < at) return patch(from, text)
          lines.push(plainParagraph(text.slice(at, next)), paras[i].xml)
          at = next + oldTexts[i].length
        }
        return joinedParagraph(lines, 0)
      }
    }
    return patch(from, text)
  }
  const body = newTexts.map((_, k) => paragraph(k))
  const xml = entryXml.slice(0, paras[0].start) + body.join('') + entryXml.slice(paras[n - 1].end)
  return pairedBookmarks(xml, entryXml)
}
