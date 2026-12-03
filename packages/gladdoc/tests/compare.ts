// SPDX-License-Identifier: Apache-2.0
// Test helper: two docx files compared part by part after the declared normalisations
// (docs/format/gladdoc.md). Symbols are renumbered as ordinals of first use, so a numbering,
// comment or note id that the codec allocated anew compares equal.
import { canon } from '../src/canon'
import { loadNormalized } from '../src/load'
import { attr, kidsEl, setAttr, textOf, walk, type XEl } from '../src/xml'

interface PartDiff {
  part: string
  kind: 'missing' | 'extra' | 'differs'
  detail?: string
}

function renumber(parts: Map<string, XEl>, main: string) {
  const order = [
    main,
    // the glossary document numbers its own lists: the codec leaves it alone
    ...[...parts.keys()]
      .filter((n) => n !== main && n !== 'word/numbering.xml' && !n.startsWith('word/glossary/'))
      .sort(),
    'word/numbering.xml',
  ]
  const walkAll = (f: (e: XEl) => void) => {
    for (const n of order) {
      const r = parts.get(n)
      if (r) walk(r, f)
    }
  }
  const num = new Map<string, string>()
  const abs = new Map<string, string>()
  walkAll((e) => {
    const v = e.name === 'w:numId' ? attr(e, 'w:val') : undefined
    if (v && !num.has(v)) num.set(v, 'N' + num.size)
  })
  const numbering = parts.get('word/numbering.xml')
  if (numbering) {
    // unreferenced instances and definitions by content: their file order is not content
    const absXml = new Map(
      kidsEl(numbering)
        .filter((e) => e.name === 'w:abstractNum')
        .map((a) => [
          attr(a, 'w:abstractNumId')!,
          canon({ ...a, attrs: a.attrs.filter(([k]) => k !== 'w:abstractNumId') }),
        ]),
    )
    const numXml = (n: XEl) =>
      absXml.get(
        attr(
          kidsEl(n).find((k) => k.name === 'w:abstractNumId')!,
          'w:val',
        )!,
      ) +
      canon({
        ...n,
        attrs: n.attrs.filter(([k]) => k !== 'w:numId'),
        kids: kidsEl(n).filter((k) => k.name !== 'w:abstractNumId'),
      })
    const rest = kidsEl(numbering).filter(
      (e) => e.name === 'w:num' && !num.has(attr(e, 'w:numId')!),
    )
    for (const e of rest.sort((a, b) => (numXml(a) < numXml(b) ? -1 : 1)))
      num.set(attr(e, 'w:numId')!, 'N' + num.size)
    const ord = (m: Map<string, string>, v: string) => +m.get(v)!.slice(1)
    const nums = kidsEl(numbering)
      .filter((e) => e.name === 'w:num')
      .sort((a, b) => ord(num, attr(a, 'w:numId')!) - ord(num, attr(b, 'w:numId')!))
    for (const n of nums) {
      const a = attr(
        kidsEl(n).find((k) => k.name === 'w:abstractNumId')!,
        'w:val',
      )!
      if (!abs.has(a)) abs.set(a, 'A' + abs.size)
    }
    const absRest = kidsEl(numbering).filter(
      (a) => a.name === 'w:abstractNum' && !abs.has(attr(a, 'w:abstractNumId')!),
    )
    for (const a of absRest.sort((x, y) =>
      absXml.get(attr(x, 'w:abstractNumId')!)! < absXml.get(attr(y, 'w:abstractNumId')!)! ? -1 : 1,
    ))
      abs.set(attr(a, 'w:abstractNumId')!, 'A' + abs.size)
    const keep = kidsEl(numbering).filter((e) => e.name !== 'w:num' && e.name !== 'w:abstractNum')
    const as = kidsEl(numbering)
      .filter((e) => e.name === 'w:abstractNum')
      .sort((a, b) => ord(abs, attr(a, 'w:abstractNumId')!) - ord(abs, attr(b, 'w:abstractNumId')!))
    numbering.kids = [...keep, ...as, ...nums]
  }
  const ids = {
    cm: new Map<string, string>(),
    fn: new Map<string, string>(),
    en: new Map<string, string>(),
  }
  const refOf: Record<string, keyof typeof ids> = {
    'w:commentReference': 'cm',
    'w:footnoteReference': 'fn',
    'w:endnoteReference': 'en',
    'w:comment': 'cm',
    'w:footnote': 'fn',
    'w:endnote': 'en',
    'w:commentRangeStart': 'cm',
    'w:commentRangeEnd': 'cm',
  }
  walkAll((e) => {
    const k = refOf[e.name]
    const v = attr(e, 'w:id')
    if (k && e.name.endsWith('Reference') && v && !ids[k].has(v)) ids[k].set(v, k + ids[k].size)
  })
  walkAll((e) => {
    const k = refOf[e.name]
    const v = attr(e, 'w:id')
    if (k && !e.name.endsWith('Reference') && !attr(e, 'w:type') && v && !ids[k].has(v))
      ids[k].set(v, k + ids[k].size)
  })
  walkAll((e) => {
    const k = refOf[e.name]
    const v = attr(e, 'w:id')
    if (k && v && ids[k].has(v)) setAttr(e, 'w:id', ids[k].get(v)!)
    if (e.name === 'w:numId' || e.name === 'w:abstractNumId') {
      const m = e.name === 'w:numId' ? num : abs
      const x = attr(e, 'w:val')
      if (x && m.has(x)) setAttr(e, 'w:val', m.get(x)!)
    }
    if (e.name === 'w:num')
      setAttr(e, 'w:numId', num.get(attr(e, 'w:numId')!) ?? attr(e, 'w:numId')!)
    if (e.name === 'w:abstractNum')
      setAttr(
        e,
        'w:abstractNumId',
        abs.get(attr(e, 'w:abstractNumId')!) ?? attr(e, 'w:abstractNumId')!,
      )
  })
  // the paraIds that link replies to comments are opaque: compare the threads, not the labels
  const cm = parts.get('word/comments.xml')
  const cex = parts.get('word/commentsExtended.xml')
  if (cm && cex) {
    const last = (c: XEl) => {
      let id = ''
      walk(c, (x) => {
        if (x.name === 'w:p' && attr(x, 'w14:paraId')) id = attr(x, 'w14:paraId')!.toLowerCase()
      })
      return id
    }
    const labels = new Map<string, string>()
    for (const c of kidsEl(cm))
      if (!labels.has(last(c)))
        labels.set(
          last(c),
          // the comment's id is already its ordinal of first reference; an unreferenced one is named by content
          /^cm\d+$/.test(attr(c, 'w:id') ?? '')
            ? 'P' + attr(c, 'w:id')
            : 'P' + (attr(c, 'w:author') ?? '') + '|' + (attr(c, 'w:date') ?? '') + '|' + textOf(c),
        )
    for (const e of kidsEl(cex)) {
      e.attrs = e.attrs.filter(([k, v]) => !(k === 'w15:done' && v === '0'))
      for (const a of e.attrs)
        if (a[0] === 'w15:paraId' || a[0] === 'w15:paraIdParent')
          a[1] = labels.get(a[1].toLowerCase()) ?? a[1]
    }
    // a paraId two comments share in the source is made unique on read: compare each once
    // an entry for no comment (left behind when comments were removed) is not rebuilt
    const seen = new Set<string>()
    cex.kids = kidsEl(cex).filter((e) => {
      const id = attr(e, 'w15:paraId') ?? ''
      // an entry that says nothing (not resolved, not a reply) is the same as none
      const says = e.attrs.some(([k]) => k === 'w15:done' || k === 'w15:paraIdParent')
      if (seen.has(id) || !id.startsWith('P') || !says) return false
      seen.add(id)
      return true
    })
  }
  const idOf = (x: XEl, k: string) => attr(x, k) ?? ''
  walkAll((e) => {
    const key = (x: XEl) =>
      x.name === 'w:comment' && !/^cm\d+$/.test(idOf(x, 'w:id'))
        ? canon({ ...x, attrs: x.attrs.filter(([k]) => k !== 'w:id') })
        : idOf(x, 'w:id').replace(/\d+/, (d) => d.padStart(6, '0'))
    if (e.name === 'w:comments' || e.name === 'w:footnotes' || e.name === 'w:endnotes')
      e.kids.sort((a, b) => (a.t === 'el' && b.t === 'el' ? (key(a) < key(b) ? -1 : 1) : 0))
    if (e.name === 'w15:commentsEx')
      e.kids.sort((a, b) =>
        a.t === 'el' && b.t === 'el' ? (idOf(a, 'w15:paraId') < idOf(b, 'w15:paraId') ? -1 : 1) : 0,
      )
  })
}

/** Normalised part equality of two docx files. */
export function compareDocx(
  a: Uint8Array,
  b: Uint8Array,
): { parts: number; equal: number; diffs: PartDiff[] } {
  const A = loadNormalized(a)
  const B = loadNormalized(b)
  renumber(A.parts, A.main)
  renumber(B.parts, B.main)
  const diffs: PartDiff[] = []
  let equal = 0
  const all = new Set([...A.parts.keys(), ...B.parts.keys()])
  // the order of core.xml's elements is not content (normalisation 10, Info)
  const coreOrder = (e: XEl | undefined) =>
    e?.kids.sort((p, q) =>
      p.t === 'el' && q.t === 'el' ? (p.name < q.name ? -1 : p.name > q.name ? 1 : 0) : 0,
    )
  for (const n of all) {
    const x = A.parts.get(n)
    const y = B.parts.get(n)
    if (n === 'docProps/core.xml') [x, y].forEach(coreOrder)
    if (!x) diffs.push({ part: n, kind: 'extra' })
    else if (!y) diffs.push({ part: n, kind: 'missing' })
    else {
      const cx = canon(x)
      const cy = canon(y)
      if (cx === cy) equal++
      else {
        let i = 0
        while (i < cx.length && cx[i] === cy[i]) i++
        diffs.push({
          part: n,
          kind: 'differs',
          detail: `@${i}\n  orig: ${cx.slice(Math.max(0, i - 120), i + 200)}\n  back: ${cy.slice(Math.max(0, i - 120), i + 200)}`,
        })
      }
    }
  }
  const ma = [...A.mediaBytes.keys()].sort().join(',')
  const mb = [...B.mediaBytes.keys()].sort().join(',')
  if (ma !== mb) diffs.push({ part: 'media', kind: 'differs', detail: `${ma}\n${mb}` })
  const va = [...A.verbatim.keys()].sort().join(',')
  const vb = [...B.verbatim.keys()].sort().join(',')
  if (va !== vb) diffs.push({ part: 'verbatim parts', kind: 'differs', detail: `${va}\n${vb}` })
  return { parts: all.size, equal, diffs }
}
