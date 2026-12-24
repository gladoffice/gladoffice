// SPDX-License-Identifier: Apache-2.0
// Test helper: the document as the Docs editor sees it (docx-engine's parse, docs-core's
// ProseMirror model, comments, notes, styles, numbering, headers and footers), with what the
// codec renumbers by design (ids, relationship ids) masked, and raw XML strings compared as
// infosets.
import { parseDocx } from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import { canon } from '../src/canon'
import { parseXml } from '../src/xml'

const MASKED = new Set([
  'rId',
  'numId',
  'abstractNumId',
  'fieldId',
  'commentStarts',
  'commentEnds',
  'commentIds',
  'commentId',
  'ids',
  'docxIndex',
  // a table's dirty-check signature: derived from the content compared beside it, run boundaries included
  'originalFormatting',
  'originalRows',
  'paraId',
  'parentId',
  'relId',
  'embedId',
  'imageRelId',
])
const NS =
  'xmlns:w="w" xmlns:wp="wp" xmlns:a="a" xmlns:r="r" xmlns:pic="pic" xmlns:m="m" xmlns:w14="w14" xmlns:mc="mc" xmlns:wps="wps" xmlns:v="v" xmlns:o="o" xmlns:w15="w15"'
const ID_ATTR = /^(id|w:id|w14:paraId|w14:textId|w14:anchorId|r:\w+|w:rsid\w*|wp14:\w+|o:spid)$/

function normStr(v: string): unknown {
  if (v.startsWith('{') || v.startsWith('[')) {
    try {
      return normVal(JSON.parse(v))
    } catch {
      /* not JSON */
    }
  }
  if (v.startsWith('<') && v.endsWith('>')) {
    try {
      const r = parseXml(`<x ${NS}>${v}</x>`)
      const strip = (e: typeof r) => {
        e.attrs = e.attrs.filter(([k]) => !ID_ATTR.test(k))
        e.kids = e.kids.filter(
          (k) =>
            !(k.t === 'el' && (k.name === 'w:proofErr' || k.name === 'w:lastRenderedPageBreak')),
        )
        for (const k of e.kids) if (k.t === 'el') strip(k)
      }
      strip(r)
      return canon(r)
    } catch {
      /* not XML: an open tag of a shell, say */
    }
    return v.replace(/\s(?:w:rsid\w*|w14:paraId|w14:textId|w:id|r:\w+)="[^"]*"/g, '')
  }
  return v
}
/** adjacent text nodes with equal marks are one text (run boundaries are not content) */
function mergeTexts(nodes: unknown[]): unknown[] {
  const out: unknown[] = []
  const rest = (o: Record<string, unknown>) => JSON.stringify({ ...o, text: undefined })
  for (const n of nodes) {
    const prev = out[out.length - 1] as Record<string, unknown> | undefined
    const cur = n as Record<string, unknown> | undefined
    // a text node (or a run of a text box) next to one with the same marks and properties
    if (
      typeof prev?.text === 'string' &&
      typeof cur?.text === 'string' &&
      (prev.type === undefined || prev.type === 'text') &&
      rest(prev) === rest(cur)
    ) {
      out[out.length - 1] = { ...prev, text: prev.text + cur.text }
      continue
    }
    out.push(n)
  }
  return out
}
function normVal(x: unknown): unknown {
  if (typeof x === 'string') return normStr(x)
  // an [attribute, value] pair of a parsed property: an id is renumbered by design
  if (Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && ID_ATTR.test(x[0]))
    return [x[0], '#']
  if (Array.isArray(x)) return mergeTexts(x.map(normVal))
  if (x && typeof x === 'object') {
    const o: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(x)) {
      // the codec writes w:history on every link (canon.ts leaves it out too)
      if (k === 'kept' && JSON.stringify(v) === '{"history":"1"}') continue
      o[k] = MASKED.has(k) || (k === 'id' && typeof v !== 'object') ? '#' : normVal(v)
    }
    return o
  }
  return x
}

/** The editor's view of a docx, ready to compare with toEqual. */
export async function engineModel(bytes: Uint8Array): Promise<unknown> {
  const p = await parseDocx(bytes)
  const doc = blocksToPmDoc(p.blocks, undefined, pmDocOptions(p))
  const noteText = (n: { text?: unknown; paragraphs?: unknown }) =>
    normVal(n.text ?? n.paragraphs ?? null)
  return {
    doc: normVal(doc),
    comments: p.comments
      .map((c) => ({
        author: c.author,
        date: c.date,
        text: normVal(c.text),
        done: !!c.done,
        reply: !!c.parentId,
      }))
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
    footnotes: p.footnotes.map(noteText),
    endnotes: p.endnotes.map(noteText),
    styles: [...p.styles.keys()].sort(),
    numbering: p.numbering.size,
    header: normVal(p.headerParas ?? null),
    footer: normVal(p.footerParas ?? null),
  }
}
