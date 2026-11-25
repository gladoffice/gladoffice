// SPDX-License-Identifier: Apache-2.0
// The canonical form of an OOXML subtree: its infoset after the normalisations .gladdoc
// declares (docs/format/gladdoc.md). The writer verifies every block against it; two trees
// with equal canonical forms are the same document as far as .gladdoc is concerned.
import ORDER from '@gladoffice/ooxml-repair/order.json' with { type: 'json' }
import { serializeXml, type XEl, type XNode } from './xml'

const order = new Map<string, Map<string, number>>()
for (const [name, spec] of Object.entries(ORDER as Record<string, string>)) {
  const m = new Map<string, number>()
  const prefix = name.slice(0, name.indexOf(':') + 1)
  spec
    .split(' ')
    .forEach((tok, i) =>
      tok.split('|').forEach((t, j) => m.set(t.includes(':') ? t : prefix + t, i * 1000 + j)),
    )
  order.set(name, m)
}

/** Put an element's children in schema order (stable for equal ranks). */
export function sortChildren(e: XEl): void {
  const m = order.get(e.name)
  if (!m) return
  const rank = (k: XNode) => (k.t === 'el' ? (m.get(k.name) ?? 999999) : 999999)
  e.kids = e.kids
    .map((k, i) => ({ k, i }))
    .sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i)
    .map((x) => x.k)
}

const TEXTY = new Set(['w:t', 'w:tab', 'w:br'])
const SYMBOL_FONT_CHAR = /[\uF000-\uF0FF]/
const DROPPED = /^(w14:paraId|w14:textId)$/
const textOfT = (e: XEl) => e.kids.map((x) => (x.t === 'tx' ? x.s : '')).join('')

interface RunInfo {
  key: string
  textOnly: boolean
}

/** Drop empty runs and merge adjacent text runs of equal formatting (and equal links). */
function mergeRuns(kids: XNode[]): XNode[] {
  const info = new WeakMap<XEl, RunInfo>()
  const out: XNode[] = []
  for (const k of kids) {
    const prev = out[out.length - 1]
    if (k.t === 'el' && k.name === 'w:r') {
      const content = k.kids.filter((c) => !(c.t === 'el' && c.name === 'w:rPr'))
      const empty = content.every((c) => c.t === 'el' && c.name === 'w:t' && !textOfT(c))
      if (!content.length || empty) continue
      const rpr = k.kids.find((c): c is XEl => c.t === 'el' && c.name === 'w:rPr')
      const key = rpr && rpr.kids.length ? serializeXml(rpr) : ''
      // a symbol-font character (U+F000-U+F0FF) is drawn run by run: its run boundary is content
      const textOnly = content.every(
        (c) =>
          c.t === 'el' &&
          TEXTY.has(c.name) &&
          !(c.name === 'w:t' && SYMBOL_FONT_CHAR.test(textOfT(c))),
      )
      const p = prev?.t === 'el' ? info.get(prev) : undefined
      if (textOnly && p && p.textOnly && p.key === key) {
        ;(prev as XEl).kids.push(...content)
        continue
      }
      const run: XEl = { ...k, kids: [...(rpr && rpr.kids.length ? [rpr] : []), ...content] }
      info.set(run, { key, textOnly })
      out.push(run)
      continue
    }
    if (
      k.t === 'el' &&
      k.name === 'w:hyperlink' &&
      prev?.t === 'el' &&
      prev.name === 'w:hyperlink'
    ) {
      if (JSON.stringify(prev.attrs) === JSON.stringify(k.attrs)) {
        const merged = mergeRuns([...prev.kids, ...k.kids])
        prev.kids = merged
        continue
      }
    }
    out.push(k)
  }
  return out
}

/** adjacent w:t of one run become one */
function mergeTexts(kids: XNode[]): XNode[] {
  const out: XNode[] = []
  for (const c of kids) {
    const prev = out[out.length - 1]
    if (c.t === 'el' && c.name === 'w:t' && prev?.t === 'el' && prev.name === 'w:t') {
      prev.kids = [{ t: 'tx', s: textOfT(prev) + textOfT(c) }]
      continue
    }
    out.push(c)
  }
  return out
}

function canonEl(e: XEl): XEl {
  const out: XEl = {
    t: 'el',
    name: e.name,
    attrs: e.attrs.filter(
      ([k]) =>
        !(e.name === 'w:t' && k === 'xml:space') &&
        !(e.name === 'w:hyperlink' && k === 'w:history') &&
        !DROPPED.test(k),
    ),
    kids: e.kids.map((k) => (k.t === 'el' ? canonEl(k) : { ...k })),
  }
  if (out.name === 'w:rPr' || out.name === 'w:pPr' || out.name === 'w:tcPr') sortChildren(out)
  const ns = out.attrs.filter(([k]) => k.startsWith('xmlns'))
  const rest = out.attrs
    .filter(([k]) => !k.startsWith('xmlns'))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
  out.attrs = [...ns, ...rest]
  if (out.name === 'w:p' || out.name === 'w:hyperlink') {
    out.kids = mergeRuns(out.kids)
    for (const k of out.kids) if (k.t === 'el' && k.name === 'w:r') k.kids = mergeTexts(k.kids)
  }
  if (out.name === 'w:r') {
    out.kids = mergeTexts(out.kids).filter(
      (k) => !(k.t === 'el' && k.name === 'w:rPr' && !k.kids.length),
    )
  }
  if (out.name === 'w:t') {
    // without xml:space="preserve" the spaces at either end are not content (Word drops them)
    const s = e.attrs.some(([k, v]) => k === 'xml:space' && v === 'preserve')
      ? textOfT(out)
      : trimXmlSpace(textOfT(out))
    out.kids = s ? [{ t: 'tx', s }] : []
  }
  return out
}

/** XML whitespace (space, tab, CR, LF) at both ends removed */
export const trimXmlSpace = (s: string): string => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')

/** The canonical text of a subtree. */
export const canon = (e: XEl): string => serializeXml(canonEl(e))
