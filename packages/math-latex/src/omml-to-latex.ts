// SPDX-License-Identifier: Apache-2.0
/**
 * OMML → LaTeX (docs/spec/equations.md, Reading Word equations): the LaTeX the parser reads
 * back into the same formula. Structures LaTeX has no name for keep their content; a
 * fragment that is not OMML gives null.
 */
import { unstyleChar } from './alphabets'
import {
  child,
  children,
  content,
  on,
  prop,
  readOmml,
  runFont,
  runText,
  type El,
} from './omml-tree'
import {
  ACCENT_GLYPHS,
  ACCENTS,
  CASES,
  DELIMITERS,
  FONTS,
  FUNCTIONS,
  MATRICES,
  NARY,
  OPERAND_STOPS,
  SPACE_COMMANDS,
  SYMBOLS,
} from './symbols'

function inverse(
  table: Readonly<Record<string, string>>,
  prefer: Record<string, string> = {},
): Map<string, string> {
  const map = new Map<string, string>(Object.entries(prefer))
  for (const [name, ch] of Object.entries(table)) if (ch && !map.has(ch)) map.set(ch, name)
  return map
}

let tables: {
  symbols: Map<string, string>
  nary: Map<string, string>
  accents: Map<string, string>
  delims: Map<string, string>
  functions: Map<string, string>
  fonts: Map<string, string>
} | null = null

function lookup() {
  if (tables) return tables
  const symbols = inverse(
    Object.fromEntries(Object.entries(SYMBOLS).filter(([, ch]) => /[^\x20-\x7e]/.test(ch))),
    { '⊥': 'perp', '←': 'leftarrow', '∣': 'mid', '∶': 'colon' },
  )
  const accents = inverse(ACCENTS)
  // Word's own accent characters and the spacing forms some files carry
  accents.set('\u0305', 'bar')
  accents.set('\u0302', 'hat')
  accents.set('\u0303', 'tilde')
  for (const [comb, glyph] of Object.entries(ACCENT_GLYPHS)) {
    const name = accents.get(comb)
    if (name && !accents.has(glyph)) accents.set(glyph, name)
  }
  const fonts = new Map<string, string>()
  for (const [name, font] of Object.entries(FONTS)) {
    const key = `${font.scr ?? ''}|${font.sty ?? ''}`
    if (!fonts.has(key)) fonts.set(key, name)
  }
  tables = {
    symbols,
    nary: inverse(Object.fromEntries(Object.entries(NARY).map(([n, v]) => [n, v.chr]))),
    accents,
    delims: inverse(DELIMITERS, { '': '.', '{': '\\{', '}': '\\}', '‖': '\\|', '|': '|' }),
    functions: inverse(Object.fromEntries(Object.entries(FUNCTIONS).map(([n, v]) => [n, v.name]))),
    fonts,
  }
  return tables
}

/**
 * Decompile one <m:oMath> into LaTeX that latexToOmml reads back into the same formula;
 * null when `xml` holds no formula, or more than one.
 */
export function ommlToLatex(xml: string): string | null {
  const roots = readOmml(xml)
  if (roots.length !== 1) return null
  const out = seq(content(roots[0]), false)
  return tidy(out)
}

/** spaces collapsed, none before a closing brace or after an opening one; \text{…} kept */
function tidy(latex: string): string {
  return latex
    .split(/(\\text(?:bf|it)?\{(?:[^{}\\]|\\.)*\})/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/[ \t\r\n]+/g, ' ')
            .replace(/(?<!\\)\{ /g, '{')
            .replace(/(?<!\\) \}/g, '}'),
    )
    .join('')
    .trim()
}

function seq(nodes: El[], inArray: boolean): string {
  let out = ''
  nodes.forEach((n, i) => {
    let piece = n.name === 'm:nary' ? nary(n, nodes[i + 1]) : node(n, inArray)
    // a run's leading + or − after something is binary, not a sign
    if (/^[+-](?! )/.test(piece) && /[^\s{(^_&]$/.test(out))
      piece = ` ${piece[0]} ${piece.slice(1)}`
    // a command name must not run into the letters after it
    if (/\\[A-Za-z]+$/.test(out) && /^[A-Za-z]/.test(piece)) out += ' '
    out += piece
  })
  return out
}

const slot = (el: El, name: string, inArray = false): string =>
  seq(content(child(el, name)), inArray)

/** a script base or argument: bare when it is one token, else braced */
function arg(latex: string): string {
  const t = latex.trim()
  if (/^(?:[A-Za-z0-9]|\\[A-Za-z]+|\\.|[^\s\\{}^_&%$#])$/u.test(t)) return t
  // \mathrm{H}, \mathbb{R}: a font command on one letter is one token too; \boldsymbol is
  // none to KaTeX, which refuses a_\boldsymbol{0}
  if (/^\\math[a-z]+\{(?:[A-Za-z0-9]|\\[A-Za-z]+)\}$/.test(t)) return t
  return `{${t}}`
}

function base(latex: string): string {
  const t = latex.trim()
  // the parser takes a whole number as a base (10^{-3})
  return t === '' ? '{}' : /^[0-9]+(?:\.[0-9]+)?$/.test(t) ? t : arg(t)
}

function node(n: El, inArray: boolean): string {
  switch (n.name) {
    case 'm:r':
      return runLatex(n, inArray)
    case 'm:f': {
      const type = prop(n, 'm:fPr', 'm:type')
      const num = slot(n, 'm:num')
      const den = slot(n, 'm:den')
      if (type === 'noBar') return `{${num} \\atop ${den}}`
      if (type === 'lin' || type === 'skw') return `${base(num)}/${base(den)}`
      return `\\frac{${num}}{${den}}`
    }
    case 'm:sSup':
      return `${base(slot(n, 'm:e'))}^${arg(slot(n, 'm:sup'))}`
    case 'm:sSub':
      return `${base(slot(n, 'm:e'))}_${arg(slot(n, 'm:sub'))}`
    case 'm:sSubSup':
      return `${base(slot(n, 'm:e'))}_${arg(slot(n, 'm:sub'))}^${arg(slot(n, 'm:sup'))}`
    case 'm:sPre':
      return `{}_${arg(slot(n, 'm:sub'))}^${arg(slot(n, 'm:sup'))}${base(slot(n, 'm:e'))}`
    case 'm:rad': {
      const deg = slot(n, 'm:deg')
      if (on(n, 'm:radPr', 'm:degHide') || deg.trim() === '') return `\\sqrt{${slot(n, 'm:e')}}`
      return `\\sqrt[${deg}]{${slot(n, 'm:e')}}`
    }
    case 'm:d':
      return delimiter(n)
    case 'm:nary':
      return nary(n, undefined)
    case 'm:func':
      return func(n)
    case 'm:limLow':
    case 'm:limUpp':
      return limit(n)
    case 'm:acc': {
      const chr = prop(n, 'm:accPr', 'm:chr') || '\u0302'
      const name = lookup().accents.get(chr)
      const e = slot(n, 'm:e')
      if (name) return `\\${name}{${e}}`
      return `\\overset{${chars(chr, false)}}{${e}}`
    }
    case 'm:bar':
      return `\\${prop(n, 'm:barPr', 'm:pos') === 'top' ? 'overline' : 'underline'}{${slot(n, 'm:e')}}`
    case 'm:groupChr':
      return groupChr(n, null)
    case 'm:m':
      return `\\begin{matrix}${matrixRows(n)}\\end{matrix}`
    case 'm:eqArr':
      return equationArray(n)
    case 'm:borderBox': {
      const up = on(n, 'm:borderBoxPr', 'm:strikeBLTR')
      const down = on(n, 'm:borderBoxPr', 'm:strikeTLBR')
      const e = slot(n, 'm:e')
      if (up && down) return `\\xcancel{${e}}`
      if (down) return `\\bcancel{${e}}`
      return up || on(n, 'm:borderBoxPr', 'm:strikeH') || on(n, 'm:borderBoxPr', 'm:strikeV')
        ? `\\cancel{${e}}`
        : `\\boxed{${e}}`
    }
    case 'm:phant': {
      const show = prop(n, 'm:phantPr', 'm:show')
      const e = slot(n, 'm:e')
      if (show === undefined || !['0', 'false', 'off'].includes(show)) return e
      if (on(n, 'm:phantPr', 'm:zeroWid')) return `\\vphantom{${e}}`
      if (on(n, 'm:phantPr', 'm:zeroAsc') && on(n, 'm:phantPr', 'm:zeroDesc'))
        return `\\hphantom{${e}}`
      return `\\phantom{${e}}`
    }
    case 'm:box':
      return slot(n, 'm:e')
    case 'm:t':
      return chars(n.text, inArray)
    default:
      // anything else (w:bookmarkStart, m:ctrlPr, unknown structures) keeps its content
      return n.name.startsWith('m:') ? seq(content(n), inArray) : ''
  }
}

function runLatex(r: El, inEqArr: boolean): string {
  const text = runText(r)
  const font = runFont(r)
  // a literal run's & is a character, never an alignment mark
  const inArray = inEqArr && !on(r, 'm:rPr', 'm:lit')
  if (font.nor) {
    if (text === '') return ''
    const raw = text.replace(/[\\{}%&$#_]/g, (c) => (c === '\\' ? '\\textbackslash ' : `\\${c}`))
    const wPr = child(r, 'w:rPr')
    const drawing = child(r, 'a:rPr')?.attrs
    const bold = child(wPr, 'w:b') || drawing?.b === '1' || drawing?.b === 'true'
    const italic = child(wPr, 'w:i') || drawing?.i === '1' || drawing?.i === 'true'
    const command = bold ? 'textbf' : italic ? 'textit' : 'text'
    return `\\${command}{${raw}}`
  }
  const sty = font.sty
  const scr = font.scr && font.scr !== 'roman' ? font.scr : undefined
  if (sty === 'p' && !scr) {
    const name = text.replace(/[\u2061\u2062\u2063\u200B]/g, '').trim()
    const fn = lookup().functions.get(name)
    if (fn) return `\\${fn} `
    // words: math mode would drop the spaces between them
    if (/\p{L}\s+\p{L}/u.test(text) && /^[\p{L}\d\s.,;:<>=+-]+$/u.test(text))
      return `\\text{${text}}`
  }
  if (!scr && sty === undefined) return chars(text, inArray)
  const command = fontCommand(scr, sty)
  const inner = chars(text, inArray)
  // only letters (and digits in a font with its own digits) change with the font
  const digitFont = (scr && scr !== 'script' && scr !== 'fraktur') || sty === 'b' || sty === 'bi'
  const changes = /[A-Za-z]|\\[A-Za-z]/.test(inner) || (digitFont && /[0-9]/.test(inner))
  if (!command || !changes || inner.trim() === '') return inner
  return `\\${command}{${inner}}`
}

/** the LaTeX font command for an OMML script and style; a script letter has no italic */
function fontCommand(scr: string | undefined, sty: string | undefined): string | null {
  const fonts = lookup().fonts
  if (scr && (sty === undefined || sty === 'i')) return fonts.get(`${scr}|p`) ?? null
  return fonts.get(`${scr ?? ''}|${sty ?? ''}`) ?? (sty === 'p' ? 'mathrm' : null)
}

/** parser-special characters escaped in math text */
const ESCAPES: Record<string, string> = {
  '{': '\\{',
  '}': '\\}',
  _: '\\_',
  '^': '\\^{}',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  '\\': '\\backslash ',
  '~': '\\sim ',
  '−': '-',
  '\u2061': '',
  '\u2062': '',
  '\u2063': '',
  '\u200B': '',
  ' ': '',
  '\n': '',
  '\t': '',
}

/** relations and binary + and − get spaces around them, as people write LaTeX */
const SPACED = new Set([...'=<>+-−'])

function chars(text: string, inArray: boolean): string {
  let out = ''
  for (const ch of text) {
    if (ch === '&') {
      out += inArray ? ' & ' : '\\&'
      continue
    }
    // a sign at the start (−x) stays unspaced
    if (SPACED.has(ch) && (!'+-−'.includes(ch) || /[^\s{(^_&]$/.test(out))) {
      out += ` ${ch === '−' ? '-' : ch} `
      continue
    }
    const escaped = ESCAPES[ch]
    if (escaped !== undefined) {
      out += escaped
      continue
    }
    const space = SPACE_COMMANDS[ch]
    if (space) {
      out += space
      continue
    }
    const name = lookup().symbols.get(ch)
    if (name) {
      out += `\\${name} `
      continue
    }
    const styled = unstyleChar(ch)
    if (styled) {
      const command = lookup().fonts.get(`${styled.font.scr ?? ''}|${styled.font.sty ?? ''}`)
      const inner = lookup().symbols.get(styled.ch)
      const letter = inner ? `\\${inner}` : styled.ch
      out += command ? `\\${command}{${letter}}` : letter
      continue
    }
    if (ch === '\u0338') {
      // a combining negation slash: \not before the character it crosses
      const last = /(\\[A-Za-z]+ ?|[^\s])$/.exec(out)
      if (last) out = `${out.slice(0, last.index)}\\not ${last[0]}`
      continue
    }
    out += ch
  }
  return out
}

function delimToken(ch: string): string {
  const token = lookup().delims.get(ch)
  if (token !== undefined) return token
  // any other single character works as a delimiter for the parser
  if ([...ch].length === 1 && !/[\\{}^_&%#$\s]/.test(ch)) return ch
  return '.'
}

function delimiter(n: El): string {
  const beg = prop(n, 'm:dPr', 'm:begChr') ?? '('
  const end = prop(n, 'm:dPr', 'm:endChr') ?? ')'
  const sep = prop(n, 'm:dPr', 'm:sepChr') ?? '|'
  const items = children(n, 'm:e')
  if (items.length === 1) {
    const inner = content(items[0])
    const only = inner.length === 1 ? inner[0]! : undefined
    if (
      beg === '(' &&
      end === ')' &&
      only?.name === 'm:f' &&
      prop(only, 'm:fPr', 'm:type') === 'noBar'
    )
      return `\\binom{${slot(only, 'm:num')}}{${slot(only, 'm:den')}}`
    if (only?.name === 'm:m' || only?.name === 'm:eqArr') {
      const env =
        Object.entries(MATRICES).find(([, d]) => d && d.beg === beg && d.end === end)?.[0] ??
        Object.entries(CASES).find(
          ([name, d]) => name !== 'dcases' && d.beg === beg && d.end === end,
        )?.[0]
      if (env) {
        const rows = only.name === 'm:m' ? matrixRows(only) : arrayRows(only)
        return `\\begin{${env}}${rows}\\end{${env}}`
      }
    }
  }
  const body = items.map((e) => seq(content(e), false)).join(` \\middle${delimToken(sep)} `)
  return `\\left${delimToken(beg)} ${body} \\right${delimToken(end)}`
}

function nary(n: El, next: El | undefined): string {
  const chr = prop(n, 'm:naryPr', 'm:chr') || '∫'
  const command = lookup().nary.get(chr)
  const limLoc = prop(n, 'm:naryPr', 'm:limLoc')
  let head = command ? `\\${command}` : `\\mathop{${chars(chr, false)}}`
  if (command && limLoc && limLoc !== NARY[command]!.limLoc)
    head += limLoc === 'undOvr' ? '\\limits' : '\\nolimits'
  if (!on(n, 'm:naryPr', 'm:subHide') && child(n, 'm:sub')) head += `_${arg(slot(n, 'm:sub'))}`
  if (!on(n, 'm:naryPr', 'm:supHide') && child(n, 'm:sup')) head += `^${arg(slot(n, 'm:sup'))}`
  const e = slot(n, 'm:e').trim()
  if (e === '') return `${head} `
  // the parser gives a big operator everything up to the next relation, + or −: braces
  // only where that would take more or less than the operand
  return endsOperand(next) && !hasTopLevelStop(content(child(n, 'm:e')))
    ? `${head} ${e}`
    : `${head} {${e}}`
}

function endsOperand(next: El | undefined): boolean {
  if (!next) return true
  if (next.name !== 'm:r' || runFont(next).nor) return next.name === 'm:r'
  const first = [...runText(next).replace(/^[\s\u2061]+/, '')][0]
  return first === undefined || OPERAND_STOPS.has(first)
}

/** a relation, + or − outside brackets among the runs of `nodes` */
function hasTopLevelStop(nodes: El[]): boolean {
  let depth = 0
  for (const n of nodes) {
    if (n.name !== 'm:r') continue
    if (runFont(n).nor) return true
    for (const ch of runText(n)) {
      if ('([{⟨⌊⌈'.includes(ch)) depth++
      else if (')]}⟩⌋⌉'.includes(ch)) depth--
      else if (depth <= 0 && OPERAND_STOPS.has(ch)) return true
    }
  }
  return false
}

/** a function head (fName) as LaTeX: \sin, \lim_{…}, \operatorname{…} */
function functionName(f: El | undefined): string {
  const nodes = content(f)
  if (nodes.length === 1) {
    const only = nodes[0]!
    if (only.name === 'm:r') {
      const name = runText(only)
        .replace(/[\u2061\u2062\u200B]/g, '')
        .trim()
      const font = runFont(only)
      // a bold function name keeps its weight
      if ((font.sty === 'b' || font.sty === 'bi') && /^[A-Za-z]+$/.test(name))
        return `\\operatorname{\\${font.sty === 'b' ? 'mathbf' : 'boldsymbol'}{${name}}}`
      const fn = lookup().functions.get(name)
      if (fn) return `\\${fn}`
      if (/^[A-Za-z][A-Za-z ]*$/.test(name)) return `\\operatorname{${name}}`
    }
    if (only.name === 'm:limLow' || only.name === 'm:limUpp') {
      const below = only.name === 'm:limLow'
      const head = functionName(child(only, 'm:e'))
      if (head.startsWith('\\')) {
        const lim = slot(only, 'm:lim')
        const known = FUNCTIONS[head.slice(1)]?.limits
        const op = head.startsWith('\\operatorname{')
          ? head.replace('\\operatorname', '\\operatorname*')
          : head
        return `${known === false ? `${op}\\limits` : op}${below ? '_' : '^'}${arg(lim)}`
      }
    }
    if (only.name === 'm:sSup' || only.name === 'm:sSub' || only.name === 'm:sSubSup') {
      const head = functionName(child(only, 'm:e'))
      if (head.startsWith('\\')) {
        const sub = only.name === 'm:sSup' ? '' : `_${arg(slot(only, 'm:sub'))}`
        const sup = only.name === 'm:sSub' ? '' : `^${arg(slot(only, 'm:sup'))}`
        const op = FUNCTIONS[head.slice(1)]?.limits ? `${head}\\nolimits` : head
        return `${op}${sub}${sup}`
      }
    }
  }
  return `\\mathop{${seq(nodes, false)}}`
}

function func(n: El): string {
  const head = functionName(child(n, 'm:fName'))
  const e = slot(n, 'm:e').trim()
  if (e === '') return `${head} `
  // \sin x, \sin(x + y) and \lim_{x \to 0} \frac{…}{…} read back the same; anything
  // longer is braced
  if (/^(?:[A-Za-z0-9]|\\[A-Za-z]+)$/.test(e)) return `${head} ${e}`
  if (e.startsWith('(') && closingParen(e) === e.length - 1) return `${head}${e}`
  const nodes = content(child(n, 'm:e'))
  const single = nodes.length === 1 && !['m:r', 'm:nary', 'm:func'].includes(nodes[0]!.name)
  return single ? `${head} ${e}` : `${head} {${e}}`
}

/** the index of the ) that closes the ( at 0 (-1 when none) */
function closingParen(s: string): number {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    if ('([{'.includes(s[i]!) && s[i - 1] !== '\\') depth++
    else if (')]}'.includes(s[i]!) && s[i - 1] !== '\\' && --depth === 0)
      return s[i] === ')' ? i : -1
  }
  return -1
}

function limit(n: El): string {
  const below = n.name === 'm:limLow'
  const e = child(n, 'm:e')
  const lim = slot(n, 'm:lim')
  const inner = content(e)
  // \lim_{x \to 0} and the other named limits
  if (inner.length === 1 && inner[0]!.name === 'm:r') {
    const name = runText(inner[0]!)
      .replace(/[\u2061\u200B]/g, '')
      .trim()
    const fn = lookup().functions.get(name)
    if (fn)
      return `\\${fn}${FUNCTIONS[fn]!.limits ? '' : '\\limits'}${below ? '_' : '^'}${arg(lim)} `
  }
  if (inner.length === 1 && inner[0]!.name === 'm:groupChr')
    return groupChr(inner[0]!, { lim, below })
  return below
    ? `\\underset{${lim}}{${seq(inner, false)}}`
    : `\\overset{${lim}}{${seq(inner, false)}}`
}

const BRACES: Record<string, string> = {
  '⏞': 'overbrace',
  '⏟': 'underbrace',
  '⎴': 'overbracket',
  '⎵': 'underbracket',
  '⏜': 'overparen',
  '⏝': 'underparen',
}
const ARROWS: Record<string, string> = {
  '→': 'xrightarrow',
  '←': 'xleftarrow',
  '⇒': 'xRightarrow',
  '⇐': 'xLeftarrow',
  '↔': 'xleftrightarrow',
  '⇔': 'xLeftrightarrow',
  '↦': 'xmapsto',
}

function groupChr(n: El, label: { lim: string; below: boolean } | null): string {
  const chr = prop(n, 'm:groupChrPr', 'm:chr') || '⏟'
  const pos = prop(n, 'm:groupChrPr', 'm:pos') ?? 'bot'
  const vertJc = prop(n, 'm:groupChrPr', 'm:vertJc') ?? (pos === 'top' ? 'bot' : 'top')
  const e = slot(n, 'm:e')
  const brace = BRACES[chr]
  if (brace && (brace.startsWith('over') ? pos === 'top' : pos === 'bot')) {
    const top = brace.startsWith('over')
    if (label && label.below !== top) return `\\${brace}{${e}}${top ? '^' : '_'}${arg(label.lim)}`
    const core = `\\${brace}{${e}}`
    if (!label) return core
    return label.below ? `\\underset{${label.lim}}{${core}}` : `\\overset{${label.lim}}{${core}}`
  }
  const arrow = ARROWS[chr]
  if (arrow && pos === 'bot' && vertJc === 'bot') {
    if (!label) return `\\${arrow}{${e}}`
    if (label.below) return `\\${arrow}[${label.lim}]{${e}}`
  }
  if (pos === 'bot' && vertJc === 'top' && ['→', '←', '↔'].includes(chr) && !label) {
    return `\\${chr === '→' ? 'underrightarrow' : chr === '←' ? 'underleftarrow' : 'underleftrightarrow'}{${e}}`
  }
  const symbol = chars(chr, false)
  const core = pos === 'top' ? `\\overset{${symbol}}{${e}}` : `\\underset{${symbol}}{${e}}`
  if (!label) return core
  return label.below ? `\\underset{${label.lim}}{${core}}` : `\\overset{${label.lim}}{${core}}`
}

function matrixRows(m: El): string {
  return children(m, 'm:mr')
    .map((row) =>
      children(row, 'm:e')
        .map((cell) => seq(content(cell), false))
        .join(' & '),
    )
    .join(' \\\\ ')
}

function arrayRows(eqArr: El): string {
  return children(eqArr, 'm:e')
    .map((row) => seq(content(row), true))
    .join(' \\\\ ')
}

function equationArray(n: El): string {
  const rows = arrayRows(n)
  // rows with & alignment marks are aligned; others are centred, as Word draws them
  const env = children(n, 'm:e').some(hasMarks) ? 'aligned' : 'gathered'
  return `\\begin{${env}}${rows}\\end{${env}}`
}

const hasMarks = (el: El): boolean =>
  el.name === 'm:r'
    ? !on(el, 'm:rPr', 'm:lit') && runText(el).includes('&')
    : content(el).some(hasMarks)
