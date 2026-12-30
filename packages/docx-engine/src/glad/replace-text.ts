// SPDX-License-Identifier: Apache-2.0
// Replace All in a part's own markup (docs-word-fidelity.md, 10).
import { cellRunContentXml } from '../generate'
import { decodeEntities } from '../parse-xml-text'
import { ancestorsOf, applyEdits, attrOf, scan, type El } from '../revision-xml'
import { escapeXmlAttr } from '../xml-utils'

/** what to replace in a paragraph's text, in order; a NUL there is no text of the paragraph.
 * `nested`: the paragraph is in a text box or a nested table. */
export type FindHits = (
  line: string,
  fallback?: boolean,
  nested?: boolean,
) => { from: number; to: number; text: string }[]

const TEXT_OF: Record<string, string> = {
  'w:tab': '\t',
  'w:br': '\n',
  'w:cr': '\n',
  'w:noBreakHyphen': '\u2011',
  'w:softHyphen': '\u00ad',
  'w:lastRenderedPageBreak': '',
}
/** what may stand between a paragraph and a run whose text is its own */
const HOLDERS = /^w:(?:hyperlink|smartTag|customXml|sdt|sdtContent|ins|moveTo|dir|bdo)$/
const LOCKED = /<w:lock w:val="(?:c|sdtC)ontentLocked"|<w(?:15)?:dataBinding\b/

/**
 * The part with the hits of each paragraph replaced; with an `author`, as tracked changes.
 * Fields, struck text, and locked or bound content controls stay, and so does another's insertion
 * while changes are tracked. `inBody`: only its text boxes and nested tables.
 */
export function replaceInPart(xml: string, hits: FindHits, author?: string, inBody = false) {
  const els = scan(xml)
  const by = author && `w:author="${escapeXmlAttr(author)}"`
  const own = (el: El) => el.name === 'w:ins' && !!by && el.attrs.includes(by)
  const locked = (el: El) =>
    el.name === 'w:sdt' &&
    LOCKED.test(/[^]*?<w:sdtContent/.exec(xml.slice(el.start, el.end))?.[0] ?? '')
  const holds = (el: El) => HOLDERS.test(el.name) && !(by && /ins|moveTo/.test(el.name) && !own(el))

  // the runs that hold a text box: the box is changed in them, so their own text stays
  const anchors = new Set(
    els.flatMap((el) => (el.name === 'w:txbxContent' ? ancestorsOf(els, el) : [])),
  )

  const lines = new Map<El, { run: El; raw: string; text: string }[]>()
  let field = 0
  for (const el of els) {
    const mark = el.name === 'w:fldChar' && attrOf(el, 'w:fldCharType')
    field += mark === 'begin' ? 1 : mark === 'end' ? -1 : 0
    const run = els[el.parent]
    if (run?.name !== 'w:r' || el.name === 'w:rPr') continue
    const around = ancestorsOf(els, run)
    const at = around.findIndex(({ name }) => name === 'w:p')
    const nested = around.filter(({ name }) => name === 'w:tbl').length > 1
    const boxed = around.some(({ name }) => name === 'w:txbxContent')
    if (at < 0 || (inBody && !nested && !boxed)) continue
    let text = attrOf(el, 'w:type') ? undefined : TEXT_OF[el.name]
    if (el.name === 'w:t') text = decodeEntities(xml.slice(el.innerStart, el.innerEnd))
    if (field || anchors.has(run) || !around.slice(0, at).every(holds) || around.some(locked))
      text = undefined
    const line = lines.get(around[at]!) ?? []
    lines.set(around[at]!, line)
    line.push({ run, raw: xml.slice(el.start, el.end), text: text ?? '\0' })
  }

  let count = 0
  let id = 0
  for (const [, n] of xml.matchAll(/\bw:id="(\d+)"/g)) id = Math.max(id, Number(n))
  const date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const edits: { start: number; end: number; text: string }[] = []
  for (const [paragraph, line] of lines) {
    // the copy of a text box for older programs is no second place
    const around = ancestorsOf(els, paragraph)
    const fallback = around.some(({ name }) => name === 'mc:Fallback')
    const nested =
      around.some(({ name }) => name === 'w:txbxContent') ||
      around.filter(({ name }) => name === 'w:tbl').length > 1
    const found = hits(line.map(({ text }) => text).join(''), fallback, nested)
    if (!fallback) count += found.length
    let start = 0
    const cut = line.map((piece) => {
      const from = start
      const to = (start += piece.text.length)
      return { ...piece, from, to, hits: found.filter((hit) => hit.to > from && hit.from < to) }
    })
    for (const run of new Set(cut.filter((piece) => piece.hits.length).map((piece) => piece.run))) {
      const format = /^<w:r\b[^>]*>(?:\s*<w:rPr>[^]*?<\/w:rPr>(?!\s*<\/w:rPrChange>))?/
      const open = format.exec(xml.slice(run.start, run.end))![0]
      const tracked = by && !ancestorsOf(els, run).some(own)
      const runOf = (content: string) => {
        // a recorded format change goes with every piece, each with its own id
        const start = tracked
          ? open.replace(/(<w:rPrChange\b[^>]*w:id=")\d+/, (_, head) => head + ++id)
          : open
        return content && `${start}${content}</w:r>`
      }
      let out = ''
      let plain = ''
      const change = (tag: 'ins' | 'del', text: string) => {
        if (!text) return
        const content = cellRunContentXml(text)
        if (!tracked) plain += tag === 'ins' ? content : ''
        else {
          const changed =
            tag === 'ins'
              ? runOf(content).replace(/<w:rPrChange\b[^]*?<\/w:rPrChange>/, '')
              : runOf(content.replace(/<(\/?)w:t(?=[ >])/g, '<$1w:delText'))
          out += `${runOf(plain)}<w:${tag} w:id="${++id}" ${by} w:date="${date}">${changed}</w:${tag}>`
          plain = ''
        }
      }
      for (const { run: of, raw, text, from, to, hits: here } of cut) {
        if (of !== run) continue
        if (!here.length) plain += raw
        let at = from
        for (const hit of here) {
          plain += cellRunContentXml(text.slice(at - from, Math.max(hit.from - from, 0)))
          if (hit.from >= from) change('ins', hit.text)
          change('del', text.slice(Math.max(hit.from - from, 0), hit.to - from))
          at = Math.min(hit.to, to)
        }
        if (here.length) plain += cellRunContentXml(text.slice(at - from))
      }
      edits.push({ start: run.start, end: run.end, text: out + runOf(plain) })
    }
  }
  return { xml: applyEdits(xml, edits), count }
}
