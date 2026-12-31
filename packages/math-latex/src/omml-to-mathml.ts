// SPDX-License-Identifier: Apache-2.0
/**
 * OMML → MathML Core, drawn by the browser (docs/spec/equations.md, Drawing equations). Word's
 * look where MathML Core leaves a choice: upright capital Greek, a thin space after a
 * function name, n-ary operators that grow in display and move their limits inline, rows of
 * an equation array aligned at their & marks, and the size the equation's runs ask for.
 */
import { styleText } from './alphabets'
import {
  child,
  children,
  content,
  on,
  prop,
  readOmml,
  runFont,
  runText,
  textFace,
  type El,
} from './omml-tree'
import {
  ACCENT_GLYPHS,
  SPACE_WIDTHS,
  type MathFont,
  type MathScript,
  type MathStyle,
} from './symbols'

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const mo = (ch: string, attrs = ''): string => `<mo${attrs}>${esc(ch)}</mo>`

/** symbols drawn as ordinary identifiers rather than operators */
const ORDINARY = new Set([...'∞∂∇∅ℏℓ℘ℵℶℷıȷ△□■◇◊✓†‡§¶©£¥€°⊤♭♮♯♣♢♡♠∠∡∢'])
/** drawn as operators, but closed up to what stands beside them */
const CLOSE = new Set([...'()[]{}|‖⟨⟩⌊⌋⌈⌉.,;!?…%‰#&@$\'"′″‴\u2061'])
/** an operator that brings its own space on both sides */
const spaced = (ch: string): boolean =>
  ch !== '' &&
  !/[\p{L}\p{M}\p{N}\s]/u.test(ch) &&
  !ORDINARY.has(ch) &&
  !CLOSE.has(ch) &&
  SPACE_WIDTHS[ch] === undefined
/** upright in Word's math italic: capital Greek */
const UPRIGHT = /[Α-Ω]/u

/** a document's m:intLim / m:naryLim: where the limits of an n-ary operator without a
 * m:limLoc of its own go */
interface MathLimits {
  intLim?: 'subSup' | 'undOvr'
  naryLim?: 'subSup' | 'undOvr'
}
/** those of the conversion in progress */
let docLimits: MathLimits = {}

/**
 * MathML for one or more <m:oMath> fragments (concatenated is fine), one <math> each;
 * '' when there is nothing to draw
 */
export function ommlToMathML(xml: string, limits: MathLimits = {}): string {
  docLimits = limits
  return readOmml(xml)
    .map((root) => {
      const body = row(content(root))
      if (!body) return ''
      const size = dominantSize(root)
      const style = size ? ` style="font-size:${size}pt"` : ''
      return `<math display="block"${style}><mrow>${body}</mrow></math>`
    })
    .join('')
}

/** the w:sz most of the equation's runs carry, in points; null when none says */
function dominantSize(root: El): number | null {
  const counts = new Map<number, number>()
  const visit = (el: El) => {
    if (el.name === 'm:r') {
      const sz = child(child(el, 'w:rPr'), 'w:sz')?.attrs['w:val']
      const half = sz ? Number(sz) : NaN
      if (half > 0) counts.set(half, (counts.get(half) ?? 0) + runText(el).length)
      return
    }
    for (const k of el.kids) visit(k)
  }
  visit(root)
  let best: number | null = null
  let most = 0
  for (const [half, n] of counts)
    if (n > most) {
      best = half / 2
      most = n
    }
  return best
}

const row = (nodes: El[]): string => nodes.map(node).join('')

function slot(el: El, name: string): string {
  return `<mrow>${row(content(child(el, name)))}</mrow>`
}

function node(n: El): string {
  switch (n.name) {
    case 'm:r':
      return run(n)
    case 'm:f':
      return fraction(n)
    case 'm:sSup':
      return `<msup>${slot(n, 'm:e')}${slot(n, 'm:sup')}</msup>`
    case 'm:sSub':
      return `<msub>${slot(n, 'm:e')}${slot(n, 'm:sub')}</msub>`
    case 'm:sSubSup':
      return `<msubsup>${slot(n, 'm:e')}${slot(n, 'm:sub')}${slot(n, 'm:sup')}</msubsup>`
    case 'm:sPre':
      return `<mmultiscripts>${slot(n, 'm:e')}<mprescripts/>${slot(n, 'm:sub')}${slot(n, 'm:sup')}</mmultiscripts>`
    case 'm:rad': {
      const inner = slot(n, 'm:e')
      const deg = content(child(n, 'm:deg'))
      if (on(n, 'm:radPr', 'm:degHide') || deg.length === 0) return `<msqrt>${inner}</msqrt>`
      return `<mroot>${inner}<mrow>${row(deg)}</mrow></mroot>`
    }
    case 'm:d':
      return delimiter(n)
    case 'm:nary':
      return nary(n)
    case 'm:func': {
      const e = content(child(n, 'm:e'))
      // Word sets a thin space between a function name and an argument it does not bracket
      const bracketed =
        e[0]?.name === 'm:d' || (e[0]?.name === 'm:r' && /^[([{|⟨]/.test(runText(e[0])))
      const space = e.length && !bracketed ? '<mspace width="0.1667em"/>' : ''
      return `<mrow>${slot(n, 'm:fName')}<mo>\u2061</mo>${space}<mrow>${row(e)}</mrow></mrow>`
    }
    case 'm:limLow':
      return `<munder>${slot(n, 'm:e')}${slot(n, 'm:lim')}</munder>`
    case 'm:limUpp':
      return `<mover>${slot(n, 'm:e')}${slot(n, 'm:lim')}</mover>`
    case 'm:acc': {
      const chr = prop(n, 'm:accPr', 'm:chr') || '\u0302'
      const glyph = ACCENT_GLYPHS[chr] ?? chr
      const wide = runLength(child(n, 'm:e')) > 1
      return `<mover accent="true">${slot(n, 'm:e')}${mo(glyph, wide ? ' stretchy="true"' : ' stretchy="false"')}</mover>`
    }
    case 'm:bar': {
      const top = prop(n, 'm:barPr', 'm:pos') === 'top'
      return top
        ? `<mover accent="true">${slot(n, 'm:e')}${mo('‾', ' stretchy="true"')}</mover>`
        : `<munder accentunder="true">${slot(n, 'm:e')}${mo('_', ' stretchy="true"')}</munder>`
    }
    case 'm:groupChr': {
      const chr = prop(n, 'm:groupChrPr', 'm:chr') || '⏟'
      const top = prop(n, 'm:groupChrPr', 'm:pos') === 'top'
      const tag = top ? 'mover' : 'munder'
      return `<${tag}>${slot(n, 'm:e')}${mo(chr, ' stretchy="true"')}</${tag}>`
    }
    case 'm:m':
      return matrix(n)
    case 'm:eqArr':
      return equationArray(n)
    case 'm:borderBox': {
      // MathML Core has no menclose: the frame is CSS on the row
      const sides = (['Top', 'Right', 'Bot', 'Left'] as const)
        .filter((side) => !on(n, 'm:borderBoxPr', `m:hide${side}`))
        .map((side) => `border-${side === 'Bot' ? 'bottom' : side.toLowerCase()}:0.06em solid`)
      const style = sides.length ? ` style="${sides.join(';')};padding:0.15em"` : ''
      return `<mrow${style}>${row(content(child(n, 'm:e')))}</mrow>`
    }
    case 'm:phant': {
      const show = prop(n, 'm:phantPr', 'm:show')
      const hidden = show !== undefined && ['0', 'false', 'off'].includes(show)
      return hidden ? `<mphantom>${slot(n, 'm:e')}</mphantom>` : slot(n, 'm:e')
    }
    case 'm:box':
      return slot(n, 'm:e')
    case 'm:t':
      return tokens(n.text, {}, false)
    default:
      // unknown structure: its content, so nothing disappears; non-math markup is skipped
      return n.name.startsWith('m:') ? row(content(n)) : ''
  }
}

function runLength(el: El | undefined): number {
  if (!el) return 0
  let n = 0
  for (const k of content(el)) n += k.name === 'm:r' ? [...runText(k).trim()].length : 2
  return n
}

function fraction(n: El): string {
  const type = prop(n, 'm:fPr', 'm:type')
  const num = slot(n, 'm:num')
  const den = slot(n, 'm:den')
  // a linear or skewed fraction is a slash, as Word draws it
  if (type === 'lin' || type === 'skw') return `<mrow>${num}${mo('/')}${den}</mrow>`
  return `<mfrac${type === 'noBar' ? ' linethickness="0"' : ''}>${num}${den}</mfrac>`
}

function delimiter(n: El): string {
  const beg = prop(n, 'm:dPr', 'm:begChr') ?? '('
  const end = prop(n, 'm:dPr', 'm:endChr') ?? ')'
  const sep = prop(n, 'm:dPr', 'm:sepChr') ?? '|'
  const grow = prop(n, 'm:dPr', 'm:grow')
  const stretch = grow !== undefined && ['0', 'false', 'off'].includes(grow) ? 'false' : 'true'
  const body = children(n, 'm:e')
    .map((e) => `<mrow>${row(content(e))}</mrow>`)
    .join(sep ? mo(sep, ` stretchy="${stretch}"`) : '')
  const open = beg ? mo(beg, ` stretchy="${stretch}"`) : ''
  const close = end ? mo(end, ` stretchy="${stretch}"`) : ''
  return `<mrow>${open}${body}${close}</mrow>`
}

function nary(n: El): string {
  const chr = prop(n, 'm:naryPr', 'm:chr') || '∫'
  const integral = /[∫-∳⨋-⨜]/u.test(chr)
  const limLoc =
    prop(n, 'm:naryPr', 'm:limLoc') ??
    (integral ? (docLimits.intLim ?? 'subSup') : (docLimits.naryLim ?? 'undOvr'))
  const subHide = on(n, 'm:naryPr', 'm:subHide') || content(child(n, 'm:sub')).length === 0
  const supHide = on(n, 'm:naryPr', 'm:supHide') || content(child(n, 'm:sup')).length === 0
  const under = limLoc === 'undOvr'
  // display: the large form; inline (math-style compact), limits below move to the side
  const op = mo(chr, ` largeop="true" movablelimits="${under ? 'true' : 'false'}" stretchy="false"`)
  let scripted = op
  if (!subHide && !supHide)
    scripted = `<${under ? 'munderover' : 'msubsup'}>${op}${slot(n, 'm:sub')}${slot(n, 'm:sup')}</${under ? 'munderover' : 'msubsup'}>`
  else if (!subHide)
    scripted = `<${under ? 'munder' : 'msub'}>${op}${slot(n, 'm:sub')}</${under ? 'munder' : 'msub'}>`
  else if (!supHide)
    scripted = `<${under ? 'mover' : 'msup'}>${op}${slot(n, 'm:sup')}</${under ? 'mover' : 'msup'}>`
  return `<mrow>${scripted}<mspace width="0.1667em"/>${slot(n, 'm:e')}</mrow>`
}

function columnAlign(m: El): string[] {
  const out: string[] = []
  for (const mc of children(child(child(m, 'm:mPr'), 'm:mcs'), 'm:mc')) {
    const jc = prop(mc, 'm:mcPr', 'm:mcJc') ?? 'center'
    const count = Math.max(1, Math.min(64, Number(prop(mc, 'm:mcPr', 'm:count') ?? '1') || 1))
    for (let i = 0; i < count; i++) out.push(jc)
  }
  return out
}

function cellStyle(jc: string | undefined, extra?: string): string {
  // MathML Core has no columnalign: the alignment (and the inset on that side) is CSS on
  // each cell
  const side = jc === 'left' || jc === 'right' ? jc : null
  const style = [
    side ? `text-align:${side}` : '',
    extra ?? (side ? `padding-${side}:0` : ''),
  ].filter(Boolean)
  return style.length ? ` style="${style.join(';')}"` : ''
}

function matrix(n: El): string {
  const aligns = columnAlign(n)
  const rows = children(n, 'm:mr')
    .map((r) => {
      const cells = children(r, 'm:e')
        .map(
          (cell, i) =>
            `<mtd${cellStyle(aligns[i] ?? aligns[aligns.length - 1])}><mrow>${row(content(cell))}</mrow></mtd>`,
        )
        .join('')
      return `<mtr>${cells}</mtr>`
    })
    .join('')
  return `<mtable>${rows}</mtable>`
}

/** a row's MathML split at its & alignment marks */
function alignedCells(rowEl: El): string[] {
  const cells: string[] = ['']
  for (const k of content(rowEl)) {
    if (k.name === 'm:r' && !on(k, 'm:rPr', 'm:lit') && runText(k).includes('&')) {
      const parts = runText(k).split('&')
      parts.forEach((part, i) => {
        if (i > 0) cells.push('')
        cells[cells.length - 1] += run(k, part)
      })
    } else cells[cells.length - 1] += node(k)
  }
  return cells
}

function equationArray(n: El): string {
  const rows = children(n, 'm:e').map(alignedCells)
  const aligned = rows.some((r) => r.length > 1)
  const body = rows
    .map((cells) => {
      // aligned rows alternate right- and left-aligned columns at their & marks, like amsmath
      const tds = cells
        .map((cell, i) =>
          aligned
            ? `<mtd${cellStyle(i % 2 === 0 ? 'right' : 'left', 'padding-left:0;padding-right:0')}><mrow>${cell}</mrow></mtd>`
            : `<mtd><mrow>${cell}</mrow></mtd>`,
        )
        .join('')
      return `<mtr>${tds}</mtr>`
    })
    .join('')
  return `<mtable>${body}</mtable>`
}

function run(r: El, text = runText(r)): string {
  const f = runFont(r)
  if (f.nor) {
    if (text === '') return ''
    const { bold, italic } = textFace(r)
    const face = [bold && 'font-weight:bold', italic && 'font-style:italic'].filter(Boolean)
    // a browser drops the spaces at the ends of a token and joins those in a row
    const kept = text.replace(/^ +| +$| {2,}/g, (s) => '\u00a0'.repeat(s.length))
    return `<mtext${face.length ? ` style="${face.join(';')}"` : ''}>${esc(kept)}</mtext>`
  }
  const font: MathFont = {}
  if (f.scr && f.scr !== 'roman') font.scr = f.scr as MathScript
  if (f.sty) font.sty = f.sty as MathStyle
  return tokens(text, font, f.sty === 'p')
}

/** Word draws the plain spaces of a run as wide as Cambria Math's */
const RUN_SPACE = '<mspace width="0.22em"/>'

/** a run's text as mn / mi / mo / mspace tokens, in its font */
function tokens(text: string, font: MathFont, upright: boolean): string {
  const clean = text.replace(/[\u2062\u2063\u200B]/g, '')
  // the gap in Word's own equations: 1 em a space there, not drawn yet (equations.md)
  if (upright && /^ +$/.test(clean)) return ''
  const styled = styleText(clean, font)
  const changed = styled !== clean
  // an upright run of letters is one word (sin, max, a unit), as Word draws it
  if (
    upright &&
    !changed &&
    /^[\p{L}][\p{L}\s]*$/u.test(clean.trim()) &&
    [...clean.trim()].length > 1
  )
    return clean.replace(/^( *)(.*?)( *)$/s, (_, before: string, word: string, after: string) =>
      [
        RUN_SPACE.repeat(before.length),
        `<mi>${esc(word)}</mi>`,
        RUN_SPACE.repeat(after.length),
      ].join(''),
    )
  const chars = [...styled]
  let out = ''
  let i = 0
  while (i < chars.length) {
    const ch = chars[i]!
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(chars[i + 1] ?? ''))) {
      let num = ''
      while (
        i < chars.length &&
        (/[0-9]/.test(chars[i]!) || (chars[i] === '.' && /[0-9]/.test(chars[i + 1] ?? '')))
      )
        num += chars[i++]
      out += `<mn>${num}</mn>`
      continue
    }
    i++
    // a combining mark (the \not slash) stays on its character
    let token = ch
    while (i < chars.length && /\p{M}/u.test(chars[i]!)) token += chars[i++]
    const width = SPACE_WIDTHS[ch]
    if (width !== undefined) {
      out += `<mspace width="${+width.toFixed(4)}em"/>`
      continue
    }
    if (ch === ' ') {
      // an operator brings its own space on both sides, a comma after it (`;` also ends the
      // escaped < and >)
      const last = /(.)<\/mo>$/u.exec(out)?.[1] ?? ''
      if (!/[,;]/.test(last) && !spaced(last) && !spaced(chars[i] ?? '')) out += RUN_SPACE
      continue
    }
    if (ch === '\t' || ch === '\u2061') continue
    if (/\p{L}/u.test(ch) || /[\u{1D400}-\u{1D7FF}]/u.test(ch)) {
      const normal = upright || changed || UPRIGHT.test(ch)
      out += `<mi${normal && [...token].length === 1 ? ' mathvariant="normal"' : ''}>${esc(token)}</mi>`
    } else if (/\p{N}/u.test(ch)) out += `<mn>${esc(token)}</mn>`
    else if (ORDINARY.has(ch)) out += `<mi mathvariant="normal">${esc(token)}</mi>`
    else {
      // parentheses in a plain run are characters, not stretchy fences; Word draws a
      // hyphen-minus as a minus sign
      const glyph = ch === '-' ? '−' : token
      out += '()[]{}|‖⟨⟩⌊⌋⌈⌉'.includes(ch) ? mo(glyph, ' stretchy="false"') : mo(glyph)
    }
  }
  return out
}
