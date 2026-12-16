// SPDX-License-Identifier: Apache-2.0
/**
 * Whole-paragraph tracked insertions and deletions in the form Word writes them:
 * every run wrapped in w:ins / w:del (deleted text as w:delText) plus a marker on
 * the paragraph mark (w:pPr/w:rPr/w:ins|w:del). A w:ins / w:del element wrapped
 * around a whole w:p is not valid WordprocessingML; Word reports the file as
 * damaged and LibreOffice drops the paragraph without a revision.
 */
import { splitXmlChildren } from './generate'
import { decodeEntities } from './parse-xml-text'
import { escapeXmlAttr } from './xml-utils'

export interface BlockRevisionMark {
  kind: 'ins' | 'del'
  author: string
  date?: string
  id?: string
}

/** Elements whose children are runs (walked for runs to wrap or unwrap). */
const RUN_CONTAINERS = new Set([
  'w:hyperlink',
  'w:smartTag',
  'w:customXml',
  'w:fldSimple',
  'w:dir',
  'w:bdo',
])

function markerXml(mark: BlockRevisionMark): string {
  return (
    `<w:${mark.kind} w:id="${escapeXmlAttr(mark.id ?? '0')}"` +
    ` w:author="${escapeXmlAttr(mark.author)}"` +
    (mark.date ? ` w:date="${escapeXmlAttr(mark.date)}"` : '') +
    '/>'
  )
}

/** Open tag, inner xml and close tag of one element (null for a self-closing one). */
function splitElement(xml: string): { open: string; inner: string; close: string } | null {
  if (/\/>$/.test(xml) && xml.indexOf('>') === xml.length - 1) return null
  const openEnd = xml.indexOf('>') + 1
  const closeStart = xml.lastIndexOf('</')
  if (openEnd <= 0 || closeStart < openEnd) return null
  return {
    open: xml.slice(0, openEnd),
    inner: xml.slice(openEnd, closeStart),
    close: xml.slice(closeStart),
  }
}

/** Rename the run's own w:t / w:instrText children (not text inside a text box). */
function renameRunText(runXml: string, toDeleted: boolean): string {
  const parts = splitElement(runXml)
  if (!parts) return runXml
  const [from, to] = toDeleted ? ['t', 'delText'] : ['delText', 't']
  const [fromInstr, toInstr] = toDeleted
    ? ['instrText', 'delInstrText']
    : ['delInstrText', 'instrText']
  const rename = (child: string, a: string, b: string) =>
    child
      .replace(new RegExp(`^<w:${a}(?=[\\s/>])`), `<w:${b}`)
      .replace(new RegExp(`</w:${a}>$`), `</w:${b}>`)
  const inner = splitXmlChildren(parts.inner)
    .map((child) =>
      child.name === `w:${from}`
        ? rename(child.xml, from, to)
        : child.name === `w:${fromInstr}`
          ? rename(child.xml, fromInstr, toInstr)
          : child.xml,
    )
    .join('')
  return parts.open + inner + parts.close
}

const RANGE_MARKERS = new Set([
  'w:commentRangeStart',
  'w:commentRangeEnd',
  'w:bookmarkStart',
  'w:bookmarkEnd',
  'w:proofErr',
  'w:permStart',
  'w:permEnd',
])

function wrapRuns(innerXml: string, mark: BlockRevisionMark, nextId?: () => string): string {
  // consecutive runs, and the range markers between them, share one wrapper as Word writes
  // them; markers after the last run of a stretch stay outside it
  let runs: string[] = []
  let between: string[] = []
  const flush = () => {
    const open = markerXml(nextId ? { ...mark, id: nextId() } : mark).replace(/\/>$/, '>')
    const out = runs.length ? `${open}${runs.join('')}</w:${mark.kind}>` : ''
    const rest = between.join('')
    runs = []
    between = []
    return out + rest
  }
  const other = (child: { name: string; xml: string }) => {
    // runs already inside a revision of the same kind stay as they are; a
    // deleted insertion nests the deletion inside the insertion (Word's form)
    if (child.name === `w:${mark.kind}`) return child.xml
    if (child.name === 'w:ins' || child.name === 'w:del' || RUN_CONTAINERS.has(child.name)) {
      const parts = splitElement(child.xml)
      return parts ? parts.open + wrapRuns(parts.inner, mark, nextId) + parts.close : child.xml
    }
    return child.xml
  }
  const out = splitXmlChildren(innerXml)
    .map((child) => {
      if (child.name === 'w:r') {
        runs.push(...between, mark.kind === 'del' ? renameRunText(child.xml, true) : child.xml)
        between = []
        return ''
      }
      if (runs.length && RANGE_MARKERS.has(child.name)) {
        between.push(child.xml)
        return ''
      }
      return flush() + other(child)
    })
    .join('')
  return out + flush()
}

/** Add the paragraph-mark marker as the first child of w:pPr/w:rPr (schema order). */
function markParagraphMark(pInner: string, mark: BlockRevisionMark): string {
  const children = splitXmlChildren(pInner)
  const marker = markerXml(mark)
  const pPrIndex = children.findIndex((c) => c.name === 'w:pPr')
  if (pPrIndex < 0) return `<w:pPr><w:rPr>${marker}</w:rPr></w:pPr>${pInner}`
  const pPr = children[pPrIndex]
  const parts = splitElement(pPr.xml)
  let pPrXml: string
  if (!parts) {
    pPrXml = `<w:pPr><w:rPr>${marker}</w:rPr></w:pPr>`
  } else {
    const pPrChildren = splitXmlChildren(parts.inner)
    const rPrIndex = pPrChildren.findIndex((c) => c.name === 'w:rPr')
    if (rPrIndex >= 0) {
      const rPr = splitElement(pPrChildren[rPrIndex].xml)
      pPrChildren[rPrIndex] = {
        name: 'w:rPr',
        xml: rPr ? `${rPr.open}${marker}${rPr.inner}${rPr.close}` : `<w:rPr>${marker}</w:rPr>`,
      }
    } else {
      // w:rPr comes before w:sectPr and w:pPrChange
      const at = pPrChildren.findIndex((c) => c.name === 'w:sectPr' || c.name === 'w:pPrChange')
      const entry = { name: 'w:rPr', xml: `<w:rPr>${marker}</w:rPr>` }
      if (at < 0) pPrChildren.push(entry)
      else pPrChildren.splice(at, 0, entry)
    }
    pPrXml = parts.open + pPrChildren.map((c) => c.xml).join('') + parts.close
  }
  return children.map((c, i) => (i === pPrIndex ? pPrXml : c.xml)).join('')
}

/**
 * Write a whole paragraph as tracked inserted or deleted, Word's way. Returns
 * null for anything that is not a single w:p element (tables keep the caller's
 * own handling). The paragraph mark keeps mark.id; given nextId, each run wrapper
 * takes a fresh id from it (revision ids are unique within the part).
 */
export function paragraphRevisionXml(
  xml: string,
  mark: BlockRevisionMark,
  nextId?: () => string,
): string | null {
  if (!/^<w:p[\s>/]/.test(xml)) return null
  if (/^<w:p\b[^>]*\/>$/.test(xml)) {
    const open = xml.replace(/\/>$/, '>')
    return `${open}${markParagraphMark('', mark)}</w:p>`
  }
  const parts = splitElement(xml)
  if (!parts) return null
  return parts.open + markParagraphMark(wrapRuns(parts.inner, mark, nextId), mark) + parts.close
}

/**
 * Split a block's XML into the content-control tags it starts or ends with and the
 * block inside them: patched original bytes of a control's first (or last) member carry
 * the control's open (or close) tags, and a revision belongs on the block inside them.
 */
export function splitSdtShell(xml: string): { head: string; inner: string; tail: string } {
  let head = ''
  let inner = xml
  for (let m; (m = /^<w:sdt[\s>][\s\S]*?<w:sdtContent(?:\s[^>]*)?>/.exec(inner));) {
    head += m[0]
    inner = inner.slice(m[0].length)
  }
  let tail = ''
  const CLOSE = '</w:sdtContent></w:sdt>'
  const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0
  while (inner.endsWith(CLOSE) && count(inner, /<\/w:sdt>/g) > count(inner, /<w:sdt[\s>]/g)) {
    tail = CLOSE + tail
    inner = inner.slice(0, -CLOSE.length)
  }
  // range markers beside the block inside the control stay outside its revision
  if (head || tail) {
    const children = splitXmlChildren(inner)
    let first = 0
    let last = children.length
    while (first < last && RANGE_MARKERS.has(children[first].name)) first++
    while (last > first && RANGE_MARKERS.has(children[last - 1].name)) last--
    if (first > 0 || last < children.length) {
      const join = (from: number, to: number) =>
        children
          .slice(from, to)
          .map((c) => c.xml)
          .join('')
      head += join(0, first)
      tail = join(last, children.length) + tail
      inner = join(first, last)
    }
  }
  return { head, inner, tail }
}

/** Attribute values of a raw tag, references decoded (escaped again on write). */
function attrsOfTag(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  const open = tag.slice(0, tag.indexOf('>') + 1)
  for (const m of open.matchAll(/([A-Za-z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    out[m[1]] = decodeEntities(m[2] ?? m[3])
  return out
}

/**
 * Every run (at any run-container depth) sits inside a w:<kind> wrapper by `author`:
 * runs another reviewer inserted or deleted stay their own revisions.
 */
function allRunsWrapped(innerXml: string, kind: 'ins' | 'del', author: string): boolean {
  return splitXmlChildren(innerXml).every((child) => {
    if (child.name === 'w:r') return false
    if (child.name === `w:${kind}`) return (attrsOfTag(child.xml)['w:author'] ?? '') === author
    if (child.name === 'w:ins' || child.name === 'w:del' || RUN_CONTAINERS.has(child.name)) {
      const parts = splitElement(child.xml)
      return !parts || allRunsWrapped(parts.inner, kind, author)
    }
    return true
  })
}

function unwrapRuns(innerXml: string, kind: 'ins' | 'del'): string {
  return splitXmlChildren(innerXml)
    .map((child) => {
      const parts = splitElement(child.xml)
      if (child.name === `w:${kind}`) {
        if (!parts) return ''
        const inner = splitXmlChildren(parts.inner)
          .map((run) =>
            run.name === 'w:r' && kind === 'del' ? renameRunText(run.xml, false) : run.xml,
          )
          .join('')
        return unwrapRuns(inner, kind)
      }
      if (
        parts &&
        (child.name === 'w:ins' || child.name === 'w:del' || RUN_CONTAINERS.has(child.name))
      )
        return parts.open + unwrapRuns(parts.inner, kind) + parts.close
      return child.xml
    })
    .join('')
}

/**
 * Recognise a paragraph written by paragraphRevisionXml (or by Word): the
 * paragraph mark carries w:ins / w:del and every run is wrapped in the same
 * kind. Returns the revision and the paragraph without it, else null.
 */
export function readParagraphRevision(
  xml: string,
): { mark: BlockRevisionMark; plainXml: string } | null {
  if (!/^<w:p[\s>]/.test(xml)) return null
  const parts = splitElement(xml)
  if (!parts) return null
  const children = splitXmlChildren(parts.inner)
  const pPr = children.find((c) => c.name === 'w:pPr')
  const pPrParts = pPr ? splitElement(pPr.xml) : null
  if (!pPrParts) return null
  const pPrChildren = splitXmlChildren(pPrParts.inner)
  const rPrIndex = pPrChildren.findIndex((c) => c.name === 'w:rPr')
  const rPrParts = rPrIndex >= 0 ? splitElement(pPrChildren[rPrIndex].xml) : null
  if (!rPrParts) return null
  const rPrChildren = splitXmlChildren(rPrParts.inner)
  const markerIndex = rPrChildren.findIndex((c) => c.name === 'w:ins' || c.name === 'w:del')
  if (markerIndex < 0) return null
  // a paragraph mark both inserted and deleted is left to the run-level model
  if (rPrChildren.filter((c) => c.name === 'w:ins' || c.name === 'w:del').length > 1) return null
  const kind = rPrChildren[markerIndex].name === 'w:ins' ? 'ins' : 'del'
  const runContent = children
    .filter((c) => c.name !== 'w:pPr')
    .map((c) => c.xml)
    .join('')
  const attrs = attrsOfTag(rPrChildren[markerIndex].xml)
  const mark: BlockRevisionMark = { kind, author: attrs['w:author'] ?? '' }
  if (!allRunsWrapped(runContent, kind, mark.author)) return null
  if (attrs['w:date']) mark.date = attrs['w:date']
  if (attrs['w:id']) mark.id = attrs['w:id']

  const rPrRest = rPrChildren.filter((_, i) => i !== markerIndex)
  const newPPrChildren = pPrChildren
    .map((c, i) =>
      i !== rPrIndex
        ? c.xml
        : rPrRest.length > 0
          ? rPrParts.open + rPrRest.map((r) => r.xml).join('') + rPrParts.close
          : '',
    )
    .join('')
  const pPrXml = newPPrChildren ? pPrParts.open + newPPrChildren + pPrParts.close : ''
  const plainInner = children
    .map((c) => (c.name === 'w:pPr' ? pPrXml : unwrapRuns(c.xml, kind)))
    .join('')
  return { mark, plainXml: parts.open + plainInner + parts.close }
}
