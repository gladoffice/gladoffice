// SPDX-License-Identifier: Apache-2.0
/**
 * The formula tree the LaTeX parser builds, one node kind per OMML structure, and its
 * OMML writer. Adjacent runs in the same font merge into one m:r, as Word writes them.
 */
import type { MathFont } from './symbols'

export type Row = MNode[]

export type MNode =
  /**
   * a run: math text in a font, or (nor) ordinary text such as \text{…}; lit marks a
   * literal \&, which an equation array would otherwise take for an alignment mark
   */
  | {
      k: 'r'
      text: string
      font?: MathFont
      nor?: boolean
      bold?: boolean
      italic?: boolean
      lit?: boolean
    }
  /** a {…} group: one atom for scripts and operands, flattened on output */
  | { k: 'grp'; e: Row }
  | { k: 'f'; num: Row; den: Row; type?: 'noBar' | 'lin' | 'skw' }
  | { k: 'rad'; deg: Row | null; e: Row }
  | { k: 'sSup'; e: Row; sup: Row }
  | { k: 'sSub'; e: Row; sub: Row }
  | { k: 'sSubSup'; e: Row; sub: Row; sup: Row }
  | { k: 'sPre'; sub: Row; sup: Row; e: Row }
  | {
      k: 'nary'
      chr: string
      limLoc: 'undOvr' | 'subSup'
      sub: Row | null
      sup: Row | null
      e: Row
    }
  | { k: 'func'; fName: Row; e: Row }
  | { k: 'limLow'; e: Row; lim: Row }
  | { k: 'limUpp'; e: Row; lim: Row }
  | { k: 'd'; beg: string; end: string; sep?: string; items: Row[] }
  | { k: 'acc'; chr: string; e: Row }
  | { k: 'bar'; pos: 'top' | 'bot'; e: Row }
  | { k: 'groupChr'; chr: string; pos: 'top' | 'bot'; vertJc?: 'top' | 'bot'; e: Row }
  | { k: 'm'; rows: Row[][]; jc?: 'left' | 'right' }
  | { k: 'eqArr'; rows: Row[] }
  | { k: 'borderBox'; e: Row; strike?: 'cancel' | 'bcancel' | 'xcancel' }
  | { k: 'phant'; e: Row; keep: 'phantom' | 'hphantom' | 'vphantom' }

/** characters XML 1.0 does not allow: Word refuses a file that holds one */
// eslint-disable-next-line no-control-regex -- the forbidden chars are the subject
export const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u{FFFE}\u{FFFF}]/gu

const esc = (s: string): string =>
  s.replace(XML_ILLEGAL, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const STRIKES = {
  cancel: ['strikeBLTR'],
  bcancel: ['strikeTLBR'],
  xcancel: ['strikeBLTR', 'strikeTLBR'],
}
const ZEROS = { phantom: [], hphantom: ['zeroAsc', 'zeroDesc'], vphantom: ['zeroWid'] }
const escAttr = (s: string): string => esc(s).replace(/"/g, '&quot;')
const val = (tag: string, value: string): string => `<m:${tag} m:val="${escAttr(value)}"/>`

function runKey(n: Extract<MNode, { k: 'r' }>): string {
  return `${n.font?.scr ?? ''}|${n.font?.sty ?? ''}|${n.nor ? 1 : 0}|${n.bold ? 1 : 0}|${n.italic ? 1 : 0}|${n.lit ? 1 : 0}`
}

function runXml(n: Extract<MNode, { k: 'r' }>, text: string): string {
  if (text === '') return ''
  // m:lit comes first in m:rPr (ECMA-376 CT_RPR)
  let mPr = n.lit ? '<m:lit/>' : ''
  if (n.nor) mPr += '<m:nor/>'
  else {
    if (n.font?.scr) mPr += val('scr', n.font.scr)
    if (n.font?.sty) mPr += val('sty', n.font.sty)
  }
  const wPr =
    n.bold || n.italic ? `<w:rPr>${n.bold ? '<w:b/>' : ''}${n.italic ? '<w:i/>' : ''}</w:rPr>` : ''
  return (
    `<m:r>${mPr ? `<m:rPr>${mPr}</m:rPr>` : ''}${wPr}` +
    `<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`
  )
}

/** groups flattened, so runs on both sides of a brace can merge */
function flatten(row: Row): Exclude<MNode, { k: 'grp' }>[] {
  const out: Exclude<MNode, { k: 'grp' }>[] = []
  for (const n of row) {
    if (n.k === 'grp') out.push(...flatten(n.e))
    else out.push(n)
  }
  return out
}

/** OMML for a row of nodes (the children of m:oMath, m:e, m:num, …) */
export function rowXml(row: Row): string {
  let out = ''
  let pending: Extract<MNode, { k: 'r' }> | null = null
  let text = ''
  const flush = () => {
    if (pending) out += runXml(pending, text)
    pending = null
    text = ''
  }
  for (const n of flatten(row)) {
    if (n.k === 'r') {
      if (pending && runKey(pending) === runKey(n)) text += n.text
      else {
        flush()
        pending = n
        text = n.text
      }
      continue
    }
    flush()
    out += nodeXml(n)
  }
  flush()
  return out
}

const slot = (tag: string, row: Row): string => `<m:${tag}>${rowXml(row)}</m:${tag}>`

function nodeXml(n: Exclude<MNode, { k: 'r' | 'grp' }>): string {
  switch (n.k) {
    case 'f':
      return (
        `<m:f>${n.type ? `<m:fPr>${val('type', n.type)}</m:fPr>` : ''}` +
        `${slot('num', n.num)}${slot('den', n.den)}</m:f>`
      )
    case 'rad':
      return n.deg === null || n.deg.length === 0
        ? `<m:rad><m:radPr>${val('degHide', '1')}</m:radPr><m:deg/>${slot('e', n.e)}</m:rad>`
        : `<m:rad>${slot('deg', n.deg)}${slot('e', n.e)}</m:rad>`
    case 'sSup':
      return `<m:sSup>${slot('e', n.e)}${slot('sup', n.sup)}</m:sSup>`
    case 'sSub':
      return `<m:sSub>${slot('e', n.e)}${slot('sub', n.sub)}</m:sSub>`
    case 'sSubSup':
      return `<m:sSubSup>${slot('e', n.e)}${slot('sub', n.sub)}${slot('sup', n.sup)}</m:sSubSup>`
    case 'sPre':
      return `<m:sPre>${slot('sub', n.sub)}${slot('sup', n.sup)}${slot('e', n.e)}</m:sPre>`
    case 'nary': {
      const pr =
        val('chr', n.chr) +
        val('limLoc', n.limLoc) +
        (n.sub === null ? val('subHide', '1') : '') +
        (n.sup === null ? val('supHide', '1') : '')
      return (
        `<m:nary><m:naryPr>${pr}</m:naryPr>` +
        slot('sub', n.sub ?? []) +
        slot('sup', n.sup ?? []) +
        `${slot('e', n.e)}</m:nary>`
      )
    }
    case 'func':
      return `<m:func>${slot('fName', n.fName)}${slot('e', n.e)}</m:func>`
    case 'limLow':
      return `<m:limLow>${slot('e', n.e)}${slot('lim', n.lim)}</m:limLow>`
    case 'limUpp':
      return `<m:limUpp>${slot('e', n.e)}${slot('lim', n.lim)}</m:limUpp>`
    case 'd': {
      const pr =
        (n.beg === '(' ? '' : val('begChr', n.beg)) +
        (n.sep === undefined ? '' : val('sepChr', n.sep)) +
        (n.end === ')' ? '' : val('endChr', n.end))
      return `<m:d>${pr ? `<m:dPr>${pr}</m:dPr>` : ''}${n.items.map((e) => slot('e', e)).join('')}</m:d>`
    }
    case 'acc':
      return `<m:acc><m:accPr>${val('chr', n.chr)}</m:accPr>${slot('e', n.e)}</m:acc>`
    case 'bar':
      return `<m:bar><m:barPr>${val('pos', n.pos)}</m:barPr>${slot('e', n.e)}</m:bar>`
    case 'groupChr':
      return (
        `<m:groupChr><m:groupChrPr>${val('chr', n.chr)}${val('pos', n.pos)}` +
        `${n.vertJc ? val('vertJc', n.vertJc) : ''}</m:groupChrPr>${slot('e', n.e)}</m:groupChr>`
      )
    case 'm': {
      // Word needs every row to have the same number of cells
      const cols = Math.max(1, ...n.rows.map((r) => r.length))
      const mPr =
        `<m:mPr><m:mcs><m:mc><m:mcPr>${val('count', String(cols))}` +
        `${val('mcJc', n.jc ?? 'center')}</m:mcPr></m:mc></m:mcs></m:mPr>`
      const rows = n.rows
        .map((r) => {
          const cells = [...r]
          while (cells.length < cols) cells.push([])
          return `<m:mr>${cells.map((c) => slot('e', c)).join('')}</m:mr>`
        })
        .join('')
      return `<m:m>${mPr}${rows}</m:m>`
    }
    case 'eqArr':
      return `<m:eqArr>${n.rows.map((r) => slot('e', r)).join('')}</m:eqArr>`
    case 'borderBox': {
      // \cancel strikes up from bottom left, \bcancel down from top left, \xcancel both
      const pr = n.strike
        ? ['hideTop', 'hideBot', 'hideLeft', 'hideRight', ...STRIKES[n.strike]]
            .map((t) => val(t, '1'))
            .join('')
        : ''
      return `<m:borderBox>${pr ? `<m:borderBoxPr>${pr}</m:borderBoxPr>` : ''}${slot('e', n.e)}</m:borderBox>`
    }
    case 'phant': {
      // \hphantom keeps only the width, \vphantom only the height
      const pr = [val('show', '0'), ...ZEROS[n.keep].map((t) => val(t, '1'))].join('')
      return `<m:phant><m:phantPr>${pr}</m:phantPr>${slot('e', n.e)}</m:phant>`
    }
  }
}
