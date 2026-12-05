// SPDX-License-Identifier: Apache-2.0
// What a round trip must keep, read from an xlsx independently of the codec's model: every
// sheet's cells (value, formula with shared formulas expanded, resolved format, other
// attributes), merged ranges, columns, the other worksheet elements, defined names, the
// workbook's settings, the style shell, and every other part as canonical XML with its
// content type. Cached results, shared-string order, counters and session noise are left out
// (the declared normalisations of docs/format/gladsheet.md).
import { unzipSync } from 'fflate'
import {
  attr,
  dec,
  kidsEl,
  parseRels,
  parseXml,
  relsPathOf,
  resolveTarget,
  serializeXml,
  shortOf,
  textOf,
  type XEl,
} from '@gladoffice/gladformat'
import { colLetters, splitAddr } from '../src/a1'
import { shiftFormula } from '../src/formula'

const VOLATILE_PARTS = /^(xl\/calcChain\.xml|docProps\/app\.xml|\[Content_Types\]\.xml)$/
const CORE_NOISE = new Set(['dcterms:modified', 'cp:lastModifiedBy', 'cp:revision'])
/** attribute order is not content: sorted, recursively */
const sorted = (e: XEl): XEl => ({
  ...e,
  attrs: [...e.attrs].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  kids: e.kids.map((k) => (k.t === 'el' ? sorted(k) : k)),
})
const canon = (e: XEl): string => serializeXml(sorted(e))
const xml = (s: string, where: string) => parseXml(s.replace(/\r\n?/g, '\n'), where)

interface Facts {
  sheets: Record<string, string[]>
  names: string[]
  workbook: string[]
  styles: string[]
  parts: Record<string, string>
  types: Record<string, string>
}

export function facts(bytes: Uint8Array): Facts {
  const pkg = unzipSync(bytes)
  const has = (p: string) => p in pkg
  const text = (p: string) => dec(pkg[p]!)
  const rels = (owner: string) => {
    const p = owner ? relsPathOf(owner) : '_rels/.rels'
    return has(p) ? parseRels(text(p), p) : []
  }
  const main = rels('').find((r) => shortOf(r.type) === 'officeDocument')!
  const wbPart = resolveTarget('', main.target)
  const wbRels = rels(wbPart)
  const target = (type: string) => {
    const r = wbRels.find((x) => shortOf(x.type) === type)
    return r ? resolveTarget(wbPart, r.target) : undefined
  }
  const wb = xml(text(wbPart), wbPart)
  const skip = new Set<string>([wbPart, relsPathOf(wbPart)])
  // styles: each cellXfs entry as its resolved content
  const sp = target('styles')
  const styleRec: string[] = []
  const out: Facts = { sheets: {}, names: [], workbook: [], styles: [], parts: {}, types: {} }
  if (sp) {
    skip.add(sp)
    const st = xml(text(sp), sp)
    const list = (n: string) =>
      kidsEl(kidsEl(st).find((e) => e.name === n) ?? { t: 'el', name: '', attrs: [], kids: [] })
    const nf = new Map(list('numFmts').map((e) => [attr(e, 'numFmtId'), attr(e, 'formatCode')]))
    const [fonts, fills, borders] = ['fonts', 'fills', 'borders'].map((n) => list(n).map(canon))
    const resolve = (x: XEl) => {
      const id = attr(x, 'numFmtId') ?? '0'
      return JSON.stringify([
        nf.has(id) ? nf.get(id) : id,
        fonts![Number(attr(x, 'fontId') ?? 0)],
        fills![Number(attr(x, 'fillId') ?? 0)],
        borders![Number(attr(x, 'borderId') ?? 0)],
        kidsEl(x).map(canon),
        x.attrs.filter(([k]) => !/^(numFmtId|fontId|fillId|borderId)$/.test(k)).sort(),
      ])
    }
    styleRec.push(...list('cellXfs').map(resolve))
    out.styles.push(...list('cellStyleXfs').map(resolve))
    for (const ch of kidsEl(st))
      if (!/^(numFmts|fonts|fills|borders|cellXfs|cellStyleXfs)$/.test(ch.name))
        out.styles.push(canon(ch))
  }
  const styleOf = (s: string | undefined) => styleRec[Number(s ?? 0)] ?? styleRec[0]
  const sstPart = target('sharedStrings')
  const sst = sstPart ? kidsEl(xml(text(sstPart), sstPart)) : []
  if (sstPart) skip.add(sstPart)
  const strOf = (si: XEl) => {
    const k = kidsEl(si)
    return k.length === 1 && k[0]!.name === 't'
      ? 's:' + textOf(k[0]!)
      : 'x:' + canon({ ...si, name: 'si' })
  }
  const sheetsEl = kidsEl(wb).find((e) => e.name === 'sheets')!
  const sheetNames = kidsEl(sheetsEl).map((s) => attr(s, 'name')!)
  for (const s of kidsEl(sheetsEl)) {
    const rid = s.attrs.find(([k]) => k.endsWith(':id'))![1]
    const rel = wbRels.find((r) => r.id === rid)!
    const part = resolveTarget(wbPart, rel.target)
    skip.add(part)
    skip.add(relsPathOf(part))
    const name = attr(s, 'name')!
    const lines = [`state ${attr(s, 'state') ?? 'visible'}`, `type ${shortOf(rel.type)}`]
    lines.push(
      ...rels(part)
        .map((r) => `rel ${r.id} ${shortOf(r.type)} ${r.target} ${r.external}`)
        .sort(),
    )
    out.sheets[name] = lines
    if (shortOf(rel.type) !== 'worksheet') {
      lines.push('raw ' + canon(xml(text(part), part)))
      continue
    }
    const root = xml(text(part), part)
    const shared = new Map<string, [string, number, number]>()
    const arrays: number[][] = []
    for (const ch of kidsEl(root)) {
      if (ch.name === 'dimension') continue
      if (ch.name === 'sheetData') {
        for (const r of kidsEl(ch)) {
          const num = Number(attr(r, 'r'))
          const ra = r.attrs.filter(([k]) => k !== 'r' && k !== 'spans' && k !== 's')
          if (ra.length || attr(r, 's'))
            lines.push(
              `row ${num} ${JSON.stringify(ra)} ${attr(r, 's') ? styleOf(attr(r, 's')) : ''}`,
            )
          for (const c of kidsEl(r)) {
            const [col, row] = splitAddr(attr(c, 'r')!)!
            const t = attr(c, 't')
            const f = kidsEl(c).find((k) => k.name === 'f')
            const v = kidsEl(c).find((k) => k.name === 'v')
            const is = kidsEl(c).find((k) => k.name === 'is')
            const other = c.attrs.filter(([k]) => !/^(r|s|t)$/.test(k))
            const extra = kidsEl(c)
              .filter((k) => !/^(f|v|is)$/.test(k.name))
              .map(canon)
            let val: string
            if (f) {
              const fa = Object.fromEntries(f.attrs)
              let ft = textOf(f)
              if (fa.t === 'array' && fa.ref) {
                const [p, q] = fa.ref.split(':')
                arrays.push([...splitAddr(p!)!, ...splitAddr(q ?? p!)!])
              }
              if (fa.t === 'shared') {
                if (ft) shared.set(fa.si!, [ft, col, row])
                else {
                  const m = shared.get(fa.si!)!
                  ft = shiftFormula(m[0], row - m[2], col - m[1])
                }
                delete fa.t
                delete fa.si
                delete fa.ref
              }
              val = `f:${ft} ${JSON.stringify(fa)}`
            } else if (
              arrays.some(
                ([c1, r1, c2, r2]) => c1! <= col && col <= c2! && r1! <= row && row <= r2!,
              )
            )
              val = ''
            else if (t === 's') val = strOf(sst[Number(textOf(v!))]!)
            else if (t === 'inlineStr') val = is ? strOf(is) : ''
            else if (t === 'str') val = v ? 's:' + textOf(v) : ''
            else if (t === 'd') val = 'd:' + (v ? textOf(v) : '')
            else val = v ? `${t ?? 'n'}:${textOf(v)}` : ''
            const style = styleOf(attr(c, 's'))
            if (!val && style === styleRec[0] && !other.length && !extra.length) continue
            lines.push(
              `${colLetters(col)}${row} ${val} | ${style === styleRec[0] ? '' : style} | ${JSON.stringify(other)} ${extra.join('')}`,
            )
          }
        }
      } else if (ch.name === 'cols')
        for (const c of kidsEl(ch))
          lines.push(
            'col ' +
              JSON.stringify(c.attrs.filter(([k]) => k !== 'style').sort()) +
              ' ' +
              (attr(c, 'style') ? styleOf(attr(c, 'style')) : ''),
          )
      else if (ch.name === 'mergeCells')
        lines.push(
          ...kidsEl(ch)
            .map((m) => 'merge ' + attr(m, 'ref'))
            .sort(),
        )
      else if (ch.name === 'sheetViews') {
        for (const v of kidsEl(ch)) {
          v.attrs = v.attrs.filter(([k]) => k !== 'tabSelected' && k !== 'topLeftCell')
          v.kids = kidsEl(v).filter((k) => k.name !== 'selection')
          for (const p of kidsEl(v))
            if (p.name === 'pane') p.attrs = p.attrs.filter(([k]) => k !== 'topLeftCell')
        }
        lines.push('views ' + canon(ch))
      } else lines.push('el ' + canon(ch))
    }
  }
  // defined names, with the scope as a sheet name
  const dn = kidsEl(wb).find((e) => e.name === 'definedNames')
  for (const d of dn ? kidsEl(dn) : []) {
    const scope = attr(d, 'localSheetId')
    const rest = d.attrs.filter(([k]) => k !== 'localSheetId' && k !== 'name').sort()
    out.names.push(
      `${scope !== undefined ? sheetNames[Number(scope)] : '*'}|${attr(d, 'name')}|${textOf(d)}|${JSON.stringify(rest)}`,
    )
  }
  out.names.sort()
  for (const ch of kidsEl(wb)) {
    if (ch.name === 'sheets' || ch.name === 'definedNames') continue
    if (ch.name === 'bookViews')
      for (const v of kidsEl(ch))
        v.attrs = v.attrs.filter(
          ([k, x]) =>
            !/^(xWindow|yWindow|windowWidth|windowHeight|firstSheet)$/.test(k) &&
            !(k === 'activeTab' && x === '0'),
        )
    if (ch.name === 'calcPr') ch.attrs = ch.attrs.filter(([k]) => k !== 'fullCalcOnLoad')
    if (ch.name === 'calcPr' && !ch.attrs.length) continue
    out.workbook.push(canon(ch))
  }
  out.workbook.push(
    'rels ' +
      wbRels
        .filter(
          (r) =>
            !/^(worksheet|chartsheet|sharedStrings|calcChain|dialogsheet)$/.test(shortOf(r.type)),
        )
        .map((r) => `${r.id} ${r.type} ${r.target}`)
        .sort()
        .join(','),
  )
  // every other part, canonical, and the content type of every part
  const ct = xml(text('[Content_Types].xml'), '[Content_Types].xml')
  const defaults = new Map(
    kidsEl(ct)
      .filter((e) => e.name === 'Default')
      .map((e) => [attr(e, 'Extension')!.toLowerCase(), attr(e, 'ContentType')!]),
  )
  const overrides = new Map(
    kidsEl(ct)
      .filter((e) => e.name === 'Override')
      .map((e) => [attr(e, 'PartName')!.slice(1), attr(e, 'ContentType')!]),
  )
  for (const p of Object.keys(pkg)) {
    if (p.endsWith('/') || VOLATILE_PARTS.test(p) || p === sstPart) continue
    if (!skip.has(p) || p === sp || p === wbPart)
      out.types[p] =
        overrides.get(p) ?? defaults.get(p.slice(p.lastIndexOf('.') + 1).toLowerCase()) ?? ''
    if (skip.has(p)) continue
    let v: string
    try {
      const root = xml(text(p), p)
      if (p === '_rels/.rels')
        root.kids = kidsEl(root).filter(
          (k) => !(attr(k, 'Type') ?? '').endsWith('/extended-properties'),
        )
      // the order of core.xml's elements is not content (normalisation 8, Info)
      if (p.startsWith('docProps/core'))
        root.kids = kidsEl(root)
          .filter((k) => !CORE_NOISE.has(k.name))
          .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      v = canon(root)
    } catch {
      v = 'bytes ' + Array.from(pkg[p]!.slice(0, 64)).join(',') + ' ' + pkg[p]!.length
    }
    out.parts[p] = v
  }
  return out
}
