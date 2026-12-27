// SPDX-License-Identifier: Apache-2.0
/**
 * LaTeX math → formula tree (docs/spec/equations.md, The LaTeX subset). A recursive-descent
 * parser over the source string: every error carries the offset it was found at.
 */
import { XML_ILLEGAL, type MNode, type Row } from './ast'
import { LatexError } from './errors'
import {
  ACCENTS,
  ALIGNED,
  CASES,
  DELIMITERS,
  ENV_ARGUMENT,
  FONTS,
  FUNCTIONS,
  IGNORED,
  MATRICES,
  NARY,
  NEGATED,
  OPERAND_STOPS,
  SPACES,
  SYMBOLS,
  TRANSPARENT_ENVS,
  type MathFont,
} from './symbols'

type Run = Extract<MNode, { k: 'r' }>

/** characters a function name does not take as its argument */
const NOT_ARGUMENTS = new Set([
  ...OPERAND_STOPS,
  ...')]}|⟩⌋⌉‖!/×÷⋅∙∘∗⋆∪∩∧∨⊕⊗',
  '\u2009',
  '\u205F',
  '\u2004',
  '\u00A0',
])
const OPENERS = new Set([...'([{⟨⌊⌈'])
const CLOSERS = new Set([...')]}⟩⌋⌉'])

const SIZED = /^(?:big|Big|bigg|Bigg)([lrm]?)$/

interface Ctx {
  src: string
  pos: number
  font: MathFont | undefined
}

/** what a sequence stopped at */
type Stop = 'end' | 'brace' | 'amp' | 'row' | 'endEnv' | 'right' | 'middle' | 'bracket' | 'sized'

export function parseLatex(src: string): Row {
  const p: Ctx = { src, pos: 0, font: undefined }
  const rows = parseRows(p, 'end')
  if (p.pos < src.length) throw unexpectedAt(p)
  // a top-level \\ or & is an aligned block, as amsmath would need it wrapped
  if (rows.length === 1 && rows[0]!.length === 1) return rows[0]![0]!
  return [{ k: 'eqArr', rows: rows.map(joinCells) }]
}

function unexpectedAt(p: Ctx): LatexError {
  const ch = p.src[p.pos] ?? ''
  if (ch === '}') return new LatexError('unexpected-close-brace', p.pos)
  if (p.src.startsWith('\\right', p.pos))
    return new LatexError('unexpected-right', p.pos, '\\right')
  if (p.src.startsWith('\\middle', p.pos))
    return new LatexError('unexpected-right', p.pos, '\\middle')
  if (p.src.startsWith('\\end', p.pos))
    return new LatexError('mismatched-end', p.pos, readEnvNameAhead(p))
  return new LatexError('unexpected-character', p.pos, ch)
}

function readEnvNameAhead(p: Ctx): string {
  return /^\\end\s*\{([^}]*)\}/.exec(p.src.slice(p.pos))?.[1] ?? ''
}

/** an aligned row's cells joined by & alignment marks (OMML keeps them as text) */
function joinCells(cells: Row[]): Row {
  const out: Row = []
  cells.forEach((cell, i) => {
    if (i > 0) out.push({ k: 'r', text: '&' })
    out.push(...cell)
  })
  return out
}

const peek = (p: Ctx): string => p.src[p.pos] ?? ''

function skipSpace(p: Ctx): void {
  for (;;) {
    const ch = peek(p)
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') p.pos++
    else if (ch === '%') {
      while (p.pos < p.src.length && peek(p) !== '\n') p.pos++
    } else return
  }
}

/** the control word or symbol after a backslash at p.pos (which it passes) */
function readCommand(p: Ctx): string {
  p.pos++ // the backslash
  const m = /^[A-Za-z]+\*?/.exec(p.src.slice(p.pos))
  // a trailing * belongs to the name only for the starred commands we know
  if (m) {
    let name = m[0]
    if (name.endsWith('*') && !['operatorname*', 'tag*'].includes(name)) name = name.slice(0, -1)
    p.pos += name.length
    return name
  }
  const ch = p.src.slice(p.pos).match(/^[\s\S]/u)?.[0] ?? ''
  p.pos += ch.length
  return ch
}

/** what the next token closes a sequence with, or null for ordinary content */
function stopAhead(p: Ctx): Stop | null {
  const ch = peek(p)
  if (ch === '') return 'end'
  if (ch === '}') return 'brace'
  if (ch === '&') return 'amp'
  if (ch === '\\') {
    const rest = p.src.slice(p.pos + 1)
    if (rest.startsWith('\\')) return 'row'
    const name = /^[A-Za-z]+/.exec(rest)?.[0]
    if (name === 'cr') return 'row'
    if (name === 'end') return 'endEnv'
    if (name === 'right') return 'right'
    if (name === 'middle') return 'middle'
    if (name && SIZED.test(name) && /[rm]$/.test(name)) return 'sized'
  }
  return null
}

/**
 * rows of &-separated cells until `until` (a closing brace, \end, end of input); a single
 * cell in a single row is plain content
 */
function parseRows(p: Ctx, until: Stop): Row[][] {
  const rows: Row[][] = [[]]
  for (;;) {
    const cell = parseSequence(p, (s) => s === until || s === 'amp' || s === 'row' || s === 'end')
    rows[rows.length - 1]!.push(cell)
    const stop = stopAhead(p)
    if (stop === 'amp') p.pos++
    else if (stop === 'row') {
      p.pos += p.src.startsWith('\\cr', p.pos) ? 3 : 2
      skipOptional(p) // \\[2pt]
      skipSpace(p)
      // \hline after a row break is a rule we do not draw
      while (/^\\h(?:dash)?line\b/.test(p.src.slice(p.pos))) {
        p.pos += p.src.startsWith('\\hline', p.pos) ? 6 : 10
        skipSpace(p)
      }
      rows.push([])
    } else break
  }
  // a trailing \\ leaves an empty last row
  const last = rows[rows.length - 1]!
  if (rows.length > 1 && last.length === 1 && last[0]!.length === 0) rows.pop()
  return rows
}

function skipOptional(p: Ctx): string | null {
  const save = p.pos
  skipSpace(p)
  if (peek(p) !== '[') {
    p.pos = save
    return null
  }
  const close = p.src.indexOf(']', p.pos)
  if (close < 0) throw new LatexError('missing-close-bracket', p.pos)
  const inner = p.src.slice(p.pos + 1, close)
  p.pos = close + 1
  return inner
}

/** a sequence of atoms until a stop the caller accepts; scripts bind to the atom before */
function parseSequence(p: Ctx, accept: (stop: Stop) => boolean): Row {
  const atoms: Row = []
  const outerFont = p.font
  let fracAt: { index: number; kind: 'over' | 'choose' | 'atop'; pos: number } | null = null
  for (;;) {
    skipSpace(p)
    const stop = stopAhead(p)
    if (stop && (accept(stop) || stop === 'end')) break
    if (stop === 'brace') throw new LatexError('unexpected-close-brace', p.pos)
    if (stop === 'right' || stop === 'middle')
      throw new LatexError('unexpected-right', p.pos, stop === 'right' ? '\\right' : '\\middle')
    if (stop === 'endEnv') throw new LatexError('mismatched-end', p.pos, readEnvNameAhead(p))
    if (stop === 'amp' || stop === 'row') break
    const ch = peek(p)
    if (ch === '^' || ch === '_') {
      attachScript(p, atoms)
      continue
    }
    if (ch === "'") {
      attachPrimes(p, atoms)
      continue
    }
    if (ch === '{') {
      atoms.push({ k: 'grp', e: parseArgument(p, '{', p.pos) })
      continue
    }
    if (ch === '\\') {
      const save = p.pos
      const name = readCommand(p)
      if (name === 'over' || name === 'choose' || name === 'atop') {
        if (fracAt) throw new LatexError('unexpected-character', save, `\\${name}`)
        fracAt = { index: atoms.length, kind: name, pos: save }
        continue
      }
      if (name in FONTS && ['bf', 'rm', 'it', 'cal'].includes(name)) {
        // old-style switch: the rest of this group
        p.font = FONTS[name]
        continue
      }
      if (name === 'color') {
        readBraced(p, name)
        continue
      }
      atoms.push(...parseCommand(p, name, save))
      continue
    }
    atoms.push(parseChar(p))
  }
  p.font = outerFont
  if (!fracAt) return foldOperands(atoms)
  // {a \over b}: everything before and after in this group
  const num = foldOperands(atoms.slice(0, fracAt.index))
  const den = foldOperands(atoms.slice(fracAt.index))
  if (fracAt.kind === 'over') return [{ k: 'f', num, den }]
  if (fracAt.kind === 'atop') return [{ k: 'f', type: 'noBar', num, den }]
  return [{ k: 'd', beg: '(', end: ')', items: [[{ k: 'f', type: 'noBar', num, den }]] }]
}

/** one ordinary character as a run (a whole surrogate pair) */
function parseChar(p: Ctx): MNode {
  const ch = p.src.slice(p.pos).match(/^[\s\S]/u)?.[0] ?? ''
  p.pos += ch.length
  if (ch === '~') return { k: 'r', text: '\u00A0' }
  // a $ ends the formula in TeX: inside one it is a second pasted formula ($a$ and $b$)
  if (ch === '$' || ch === '#' || ch.search(XML_ILLEGAL) >= 0)
    throw new LatexError('unexpected-character', p.pos - 1, ch)
  return run(p, ch)
}

/**
 * a run in the current font; the font only marks what it changes: letters, and digits
 * in a font with its own digits (OMML → LaTeX writes it back the same way)
 */
function run(p: Ctx, text: string): Run {
  const font = p.font
  if (!font) return { k: 'r', text }
  const digitFont =
    font.scr === 'double-struck' ||
    font.scr === 'sans-serif' ||
    font.scr === 'monospace' ||
    font.sty === 'b' ||
    font.sty === 'bi'
  const marks = /\p{L}/u.test(text) || (digitFont && /\p{N}/u.test(text))
  return marks ? { k: 'r', text, font } : { k: 'r', text }
}

function attachScript(p: Ctx, atoms: Row): void {
  const ch = peek(p)
  const at = p.pos
  p.pos++
  const first = parseArgument(p, ch === '^' ? 'superscript' : 'subscript', at)
  skipSpace(p)
  let sub: Row | null = ch === '_' ? first : null
  let sup: Row | null = ch === '^' ? first : null
  const other = peek(p)
  if ((other === '^' && sup === null) || (other === '_' && sub === null)) {
    const at2 = p.pos
    p.pos++
    const second = parseArgument(p, other === '^' ? 'superscript' : 'subscript', at2)
    if (other === '^') sup = second
    else sub = second
  }
  const base = atoms.pop()
  // primes already on the base join the superscript (f'^2)
  if (base?.k === 'sSup' && base.sup.every((n) => n.k === 'r' && /^[′″‴]+$/.test(n.text)) && sup) {
    atoms.push(
      sub
        ? { k: 'sSubSup', e: base.e, sub, sup: [...base.sup, ...sup] }
        : { k: 'sSup', e: base.e, sup: [...base.sup, ...sup] },
    )
    return
  }
  // {}^{14}_{6}C: scripts on an empty group before the base are prescripts
  if (base?.k === 'grp' && base.e.length === 0) {
    skipSpace(p)
    const target = parseAtomForPrescript(p)
    atoms.push({ k: 'sPre', sub: sub ?? [], sup: sup ?? [], e: target })
    return
  }
  const e = base === undefined ? [] : baseRow(base)
  // a number is one base, as Word builds 10^{-3} (TeX draws the same either way)
  if (base?.k === 'r' && !base.font && /^[0-9]$/.test(base.text)) {
    for (
      let last = atoms[atoms.length - 1];
      last?.k === 'r' && !last.font && /^[0-9.]$/.test(last.text);
      last = atoms[atoms.length - 1]
    )
      e.unshift(atoms.pop()!)
  }
  if (sub && sup) atoms.push({ k: 'sSubSup', e, sub, sup })
  else if (sup) atoms.push({ k: 'sSup', e, sup })
  else atoms.push({ k: 'sSub', e, sub: sub ?? [] })
}

function parseAtomForPrescript(p: Ctx): Row {
  const stop = stopAhead(p)
  if (stop) return []
  if (peek(p) === '\\') {
    const save = p.pos
    const name = readCommand(p)
    return parseCommand(p, name, save)
  }
  if (peek(p) === '{') return parseArgument(p, '{', p.pos)
  return [parseChar(p)]
}

function baseRow(base: MNode): Row {
  return base.k === 'grp' ? base.e : [base]
}

function attachPrimes(p: Ctx, atoms: Row): void {
  let count = 0
  while (peek(p) === "'") {
    count++
    p.pos++
  }
  const primes = count === 1 ? '′' : count === 2 ? '″' : count === 3 ? '‴' : '′'.repeat(count)
  const base = atoms.pop()
  atoms.push({
    k: 'sSup',
    e: base === undefined ? [] : baseRow(base),
    sup: [{ k: 'r', text: primes }],
  })
}

/**
 * a required argument: {…} or exactly one token, as LaTeX reads it; `what` names the
 * command in the error, `at` is where it started
 */
function parseArgument(p: Ctx, what: string, at: number): Row {
  skipSpace(p)
  const ch = peek(p)
  if (ch === '{') {
    const open = p.pos
    p.pos++
    const inner = parseSequence(p, (s) => s === 'brace')
    if (peek(p) !== '}') throw new LatexError('missing-close-brace', open)
    p.pos++
    return inner
  }
  if (ch === '' || ch === '}' || ch === '^' || ch === '_' || ch === '&' || stopAhead(p) === 'row')
    throw new LatexError(
      'missing-argument',
      at,
      what.startsWith('\\') ? what : `${what === 'superscript' ? '^' : '_'}`,
    )
  if (ch === '\\') {
    const save = p.pos
    const name = readCommand(p)
    return parseCommand(p, name, save)
  }
  return [parseChar(p)]
}

/** the raw text of a {…} argument (environment names, \text, colours) */
function readBraced(p: Ctx, command: string): string {
  skipSpace(p)
  if (peek(p) !== '{') throw new LatexError('missing-argument', p.pos, `\\${command}`)
  const open = p.pos
  let depth = 0
  for (let i = p.pos; i < p.src.length; i++) {
    const ch = p.src[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) {
      p.pos = i + 1
      return p.src.slice(open + 1, i)
    }
  }
  throw new LatexError('missing-close-brace', open)
}

function parseCommand(p: Ctx, name: string, at: number): Row {
  if (name in SYMBOLS) return [run(p, SYMBOLS[name]!)]
  if (name in SPACES) return SPACES[name] ? [{ k: 'r', text: SPACES[name]! }] : []
  if (name in NARY) return [parseNary(p, name)]
  if (name in FUNCTIONS) {
    const fn = FUNCTIONS[name]!
    return [functionHead(p, [{ k: 'r', text: fn.name, font: { sty: 'p' } }], fn.limits)]
  }
  if (name in ACCENTS)
    return [{ k: 'acc', chr: ACCENTS[name]!, e: parseArgument(p, `\\${name}`, at) }]
  if (name in FONTS) {
    const outer = p.font
    p.font = FONTS[name]
    try {
      return [{ k: 'grp', e: parseArgument(p, `\\${name}`, at) }]
    } finally {
      p.font = outer
    }
  }
  if (name in IGNORED) {
    for (let i = 0; i < IGNORED[name]!; i++) readBraced(p, name)
    return []
  }
  switch (name) {
    // KaTeX's shortcuts for \mathbb{N}, \mathbb{R} and \mathbb{Z}
    case 'N':
    case 'R':
    case 'Z': {
      const outer = p.font
      p.font = FONTS.mathbb
      try {
        return [{ k: 'grp', e: [run(p, name)] }]
      } finally {
        p.font = outer
      }
    }
    case 'frac':
    case 'dfrac':
    case 'tfrac':
    case 'cfrac': {
      skipOptional(p)
      const num = parseArgument(p, `\\${name}`, at)
      const den = parseArgument(p, `\\${name}`, at)
      return [{ k: 'f', num, den }]
    }
    case 'binom':
    case 'dbinom':
    case 'tbinom': {
      const num = parseArgument(p, `\\${name}`, at)
      const den = parseArgument(p, `\\${name}`, at)
      return [{ k: 'd', beg: '(', end: ')', items: [[{ k: 'f', type: 'noBar', num, den }]] }]
    }
    case 'sqrt': {
      const degree = readBracketArgument(p)
      return [{ k: 'rad', deg: degree, e: parseArgument(p, '\\sqrt', at) }]
    }
    case 'root': {
      // \root n \of x
      const ofAt = p.src.indexOf('\\of', p.pos)
      if (ofAt < 0) throw new LatexError('missing-argument', at, '\\root')
      const deg = parseLatexSlice(p, p.pos, ofAt)
      p.pos = ofAt + 3
      return [{ k: 'rad', deg, e: parseArgument(p, '\\root', at) }]
    }
    case 'overline':
      return [{ k: 'bar', pos: 'top', e: parseArgument(p, '\\overline', at) }]
    case 'underline':
      return [{ k: 'bar', pos: 'bot', e: parseArgument(p, '\\underline', at) }]
    case 'overbrace':
    case 'underbrace':
    case 'overbracket':
    case 'underbracket':
    case 'overparen':
    case 'underparen': {
      const top = name.startsWith('over')
      const chr = { brace: top ? '⏞' : '⏟', bracket: top ? '⎴' : '⎵', paren: top ? '⏜' : '⏝' }[
        name.slice(top ? 4 : 5) as 'brace' | 'bracket' | 'paren'
      ]
      const group: MNode = {
        k: 'groupChr',
        chr,
        pos: top ? 'top' : 'bot',
        e: parseArgument(p, `\\${name}`, at),
      }
      // the label goes over (or under) the brace
      skipSpace(p)
      const script = peek(p)
      if (script === (top ? '^' : '_')) {
        const sAt = p.pos
        p.pos++
        const lim = parseArgument(p, top ? 'superscript' : 'subscript', sAt)
        return [top ? { k: 'limUpp', e: [group], lim } : { k: 'limLow', e: [group], lim }]
      }
      return [group]
    }
    case 'underrightarrow':
    case 'underleftarrow':
    case 'underleftrightarrow': {
      const chr = name === 'underrightarrow' ? '→' : name === 'underleftarrow' ? '←' : '↔'
      return [
        { k: 'groupChr', chr, pos: 'bot', vertJc: 'top', e: parseArgument(p, `\\${name}`, at) },
      ]
    }
    case 'overset':
    case 'stackrel':
    case 'underset': {
      const lim = parseArgument(p, `\\${name}`, at)
      const e = parseArgument(p, `\\${name}`, at)
      return [name === 'underset' ? { k: 'limLow', e, lim } : { k: 'limUpp', e, lim }]
    }
    case 'xrightarrow':
    case 'xleftarrow':
    case 'xRightarrow':
    case 'xLeftarrow':
    case 'xleftrightarrow':
    case 'xLeftrightarrow':
    case 'xmapsto': {
      const chr = {
        xrightarrow: '→',
        xleftarrow: '←',
        xRightarrow: '⇒',
        xLeftarrow: '⇐',
        xleftrightarrow: '↔',
        xLeftrightarrow: '⇔',
        xmapsto: '↦',
      }[name]
      const below = readBracketArgument(p)
      const above = parseArgument(p, `\\${name}`, at)
      // Word's arrow with text: the text sits on a group character drawn under it
      const arrow: MNode = { k: 'groupChr', chr, pos: 'bot', vertJc: 'bot', e: above }
      return [below && below.length ? { k: 'limLow', e: [arrow], lim: below } : arrow]
    }
    case 'text':
    case 'textrm':
    case 'textnormal':
    case 'textup':
    case 'mbox':
    case 'hbox':
    case 'textsf':
    case 'texttt':
    case 'textbf':
    case 'textit':
    case 'emph':
      return textRuns(
        p,
        readBraced(p, name),
        name === 'textbf',
        name === 'textit' || name === 'emph',
        at,
      )
    case 'operatorname':
    case 'operatorname*':
    case 'mathop': {
      const text = readBraced(p, name)
      const label = plainName(text)
      const head: Row =
        label === null
          ? parseLatexSlice(p, p.pos - text.length - 1, p.pos - 1)
          : [{ k: 'r', text: label, font: { sty: 'p' } }]
      return [functionHead(p, head, name !== 'operatorname')]
    }
    case 'left':
      return [parseLeftRight(p, at)]
    case 'begin':
      return parseEnvironment(p, at)
    case 'not': {
      skipSpace(p)
      let target: string
      if (peek(p) === '\\') {
        const save = p.pos
        const next = readCommand(p)
        target = SYMBOLS[next] ?? ''
        if (!target) {
          p.pos = save
          throw new LatexError('unknown-command', save, `\\${next}`)
        }
      } else {
        target = peek(p) === '' ? '' : (p.src.slice(p.pos).match(/^[\s\S]/u)?.[0] ?? '')
        p.pos += target.length
      }
      return [run(p, NEGATED[target] ?? `${target}\u0338`)]
    }
    case 'boxed':
    case 'fbox':
      return [
        {
          k: 'borderBox',
          e: name === 'fbox' ? textOrMath(p, name, at) : parseArgument(p, `\\${name}`, at),
        },
      ]
    case 'cancel':
    case 'bcancel':
    case 'xcancel':
      return [{ k: 'borderBox', strike: name, e: parseArgument(p, `\\${name}`, at) }]
    case 'phantom':
    case 'hphantom':
    case 'vphantom':
      return [{ k: 'phant', keep: name, e: parseArgument(p, `\\${name}`, at) }]
    case 'textcolor':
    case 'colorbox': {
      readBraced(p, name)
      return [{ k: 'grp', e: parseArgument(p, `\\${name}`, at) }]
    }
    case 'substack':
    case 'smash':
      if (name === 'substack') {
        const open = p.pos
        skipSpace(p)
        if (peek(p) !== '{') throw new LatexError('missing-argument', at, '\\substack')
        p.pos++
        const rows = parseRows(p, 'brace')
        if (peek(p) !== '}') throw new LatexError('missing-close-brace', open)
        p.pos++
        return [{ k: 'eqArr', rows: rows.map(joinCells) }]
      }
      skipOptional(p)
      return [{ k: 'grp', e: parseArgument(p, `\\${name}`, at) }]
    case 'hspace':
    case 'hspace*':
    case 'hskip':
    case 'mspace':
      if (peek(p) === '*') p.pos++
      if (name === 'hskip') readDimension(p)
      else readBraced(p, name)
      return [{ k: 'r', text: '\u2003' }]
    case 'kern':
    case 'mkern':
    case 'mskip':
      readDimension(p)
      return [{ k: 'r', text: '\u2009' }]
    case 'pmod':
    case 'pod': {
      const inner = parseArgument(p, `\\${name}`, at)
      const items: Row =
        name === 'pmod'
          ? [{ k: 'r', text: 'mod', font: { sty: 'p' } }, { k: 'r', text: '\u2004' }, ...inner]
          : inner
      return [
        { k: 'r', text: '\u2003' },
        { k: 'd', beg: '(', end: ')', items: [items] },
      ]
    }
    case 'bmod':
    case 'mod':
      return [{ k: 'r', text: 'mod', font: { sty: 'p' } }]
    case '&':
      return [{ k: 'r', text: '&', lit: true }]
    case '{':
    case '}':
    case '%':
    case '$':
    case '#':
    case '_':
    case '^':
      return [run(p, name)]
    case '|':
      return [run(p, '‖')]
    case '\\':
      throw new LatexError('unexpected-character', at, '\\\\')
    default: {
      const sized = SIZED.exec(name)
      if (sized) return [parseSized(p, sized[1] ?? '', at)]
      throw new LatexError('unknown-command', at, `\\${name}`)
    }
  }
}

/** an optional [...] argument parsed as math (\sqrt[3], \xrightarrow[below]) */
function readBracketArgument(p: Ctx): Row | null {
  skipSpace(p)
  if (peek(p) !== '[') return null
  const open = p.pos
  let depth = 0
  for (let i = p.pos; i < p.src.length; i++) {
    const ch = p.src[i]
    if (ch === '{') depth++
    else if (ch === '}') depth--
    else if (ch === ']' && depth === 0) {
      const inner = parseLatexSlice(p, open + 1, i)
      p.pos = i + 1
      return inner
    }
  }
  throw new LatexError('missing-close-bracket', open)
}

/** parse src[from, to) on its own, keeping error offsets in the whole source */
function parseLatexSlice(p: Ctx, from: number, to: number): Row {
  const sub: Ctx = { src: p.src.slice(0, to), pos: from, font: p.font }
  const row = parseSequence(sub, () => false)
  if (sub.pos < to) throw unexpectedAt(sub)
  return row
}

function readDimension(p: Ctx): void {
  skipSpace(p)
  const m = /^-?[\d.]*\s*(?:em|ex|mu|pt|px|cm|mm|in)?/.exec(p.src.slice(p.pos))
  if (m) p.pos += m[0].length
}

/** a name for a function head, or null when it holds markup to parse */
function plainName(text: string): string | null {
  const t = text
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return /^[A-Za-z][A-Za-z ]*$/.test(t) ? t : null
}

/** \text{…}: ordinary text, with $…$ inside parsed as math again */
function textRuns(p: Ctx, raw: string, bold: boolean, italic: boolean, at: number): Row {
  const out: Row = []
  const parts = raw.split(/(?<!\\)\$/)
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const start = p.src.indexOf(part, at)
      out.push(...(start >= 0 ? parseLatexSlice(p, start, start + part.length) : []))
      return
    }
    const text = part
      .replace(/\\([{}%&$#_])/g, '$1')
      .replace(/\\textbackslash\b\s?/g, '\\')
      .replace(/~/g, '\u00A0')
    if (text)
      out.push({
        k: 'r',
        text,
        nor: true,
        lit: text.includes('&'),
        ...(bold ? { bold } : {}),
        ...(italic ? { italic } : {}),
      })
  })
  return out
}

function textOrMath(p: Ctx, name: string, at: number): Row {
  return textRuns(p, readBraced(p, name), false, false, at)
}

/**
 * a function name (\sin, \lim, \operatorname{…}) with its scripts; `limits` puts a
 * subscript under it. The argument is attached by foldOperands.
 */
function functionHead(p: Ctx, name: Row, limits: boolean): MNode {
  let head: Row = name
  let useLimits = limits
  for (;;) {
    skipSpace(p)
    if (p.src.startsWith('\\limits', p.pos)) {
      p.pos += 7
      useLimits = true
    } else if (p.src.startsWith('\\nolimits', p.pos)) {
      p.pos += 9
      useLimits = false
    } else break
  }
  let sub: Row | null = null
  let sup: Row | null = null
  for (let i = 0; i < 2; i++) {
    skipSpace(p)
    const ch = peek(p)
    if ((ch === '_' && !sub) || (ch === '^' && !sup)) {
      const at = p.pos
      p.pos++
      const arg = parseArgument(p, ch === '^' ? 'superscript' : 'subscript', at)
      if (ch === '_') sub = arg
      else sup = arg
    } else break
  }
  if (useLimits) {
    if (sub) head = [{ k: 'limLow', e: head, lim: sub }]
    if (sup) head = [{ k: 'limUpp', e: head, lim: sup }]
  } else if (sub && sup) head = [{ k: 'sSubSup', e: head, sub, sup }]
  else if (sub) head = [{ k: 'sSub', e: head, sub }]
  else if (sup) head = [{ k: 'sSup', e: head, sup }]
  return { k: 'func', fName: head, e: [] }
}

function parseNary(p: Ctx, name: string): MNode {
  const op = NARY[name]!
  let limLoc = op.limLoc
  let sub: Row | null = null
  let sup: Row | null = null
  for (let i = 0; i < 4; i++) {
    skipSpace(p)
    if (p.src.startsWith('\\limits', p.pos)) {
      p.pos += 7
      limLoc = 'undOvr'
      continue
    }
    if (p.src.startsWith('\\nolimits', p.pos)) {
      p.pos += 9
      limLoc = 'subSup'
      continue
    }
    const ch = peek(p)
    if ((ch === '_' && !sub) || (ch === '^' && !sup)) {
      const at = p.pos
      p.pos++
      const arg = parseArgument(p, ch === '^' ? 'superscript' : 'subscript', at)
      if (ch === '_') sub = arg
      else sup = arg
    } else break
  }
  return { k: 'nary', chr: op.chr, limLoc, sub, sup, e: [] }
}

function readDelimiter(p: Ctx, command: string): string {
  skipSpace(p)
  const at = p.pos
  let token: string
  if (peek(p) === '\\') {
    const name = readCommand(p)
    token = `\\${name}`
  } else {
    token = p.src.slice(p.pos).match(/^[\s\S]/u)?.[0] ?? ''
    p.pos += token.length
  }
  if (token === '') throw new LatexError('missing-argument', at, command)
  const ch = DELIMITERS[token]
  if (ch === undefined) {
    // any other single character is drawn as it is, as Word draws it
    if (!token.startsWith('\\') && !/[{}^_&%#$]/.test(token)) return token
    throw new LatexError('bad-delimiter', at, token)
  }
  return ch
}

function parseLeftRight(p: Ctx, at: number): MNode {
  const beg = readDelimiter(p, '\\left')
  const items: Row[] = []
  let sep: string | undefined
  for (;;) {
    items.push(parseSequence(p, (s) => s === 'right' || s === 'middle'))
    const stop = stopAhead(p)
    if (stop === 'middle') {
      p.pos += '\\middle'.length
      sep = readDelimiter(p, '\\middle')
      continue
    }
    if (stop !== 'right') throw new LatexError('missing-right', at)
    p.pos += '\\right'.length
    break
  }
  const end = readDelimiter(p, '\\right')
  return sep === undefined ? { k: 'd', beg, end, items } : { k: 'd', beg, end, sep, items }
}

/** \bigl( … \bigr) as one delimiter pair; a lone \big( is its character */
function parseSized(p: Ctx, side: string, at: number): MNode {
  const ch = readDelimiter(p, '\\big')
  if (side !== 'l') return run(p, ch)
  const body = parseSequence(p, (s) => s === 'sized')
  if (stopAhead(p) !== 'sized') return { k: 'grp', e: [run(p, ch), ...body] }
  const closeAt = p.pos
  const close = readCommand(p)
  if (!/r$/.test(close)) {
    p.pos = closeAt
    return { k: 'grp', e: [run(p, ch), ...body] }
  }
  void at
  const end = readDelimiter(p, `\\${close}`)
  return { k: 'd', beg: ch, end, items: [body] }
}

function parseEnvironment(p: Ctx, at: number): Row {
  const env = readBraced(p, 'begin').trim()
  const known =
    env in MATRICES ||
    env in CASES ||
    ALIGNED.has(env) ||
    TRANSPARENT_ENVS.has(env) ||
    env === 'subarray'
  if (!known) throw new LatexError('unknown-environment', at, env)
  if (ENV_ARGUMENT.has(env) || env === 'subarray') readBraced(p, env)
  const rows = parseRows(p, 'endEnv')
  if (stopAhead(p) !== 'endEnv') throw new LatexError('missing-end', at, env)
  const endAt = p.pos
  p.pos += 4
  const closing = readBraced(p, 'end').trim()
  if (closing !== env) throw new LatexError('mismatched-end', endAt, closing)
  if (TRANSPARENT_ENVS.has(env)) {
    return rows.length === 1 && rows[0]!.length === 1
      ? rows[0]![0]!
      : [{ k: 'eqArr', rows: rows.map(joinCells) }]
  }
  if (ALIGNED.has(env) || env === 'subarray') return [{ k: 'eqArr', rows: rows.map(joinCells) }]
  const cases = CASES[env]
  if (cases) {
    const matrix: MNode = { k: 'm', rows, jc: 'left' }
    return [{ k: 'd', beg: cases.beg, end: cases.end, items: [[matrix]] }]
  }
  const delims = MATRICES[env]
  const matrix: MNode = { k: 'm', rows }
  return [delims ? { k: 'd', beg: delims.beg, end: delims.end, items: [[matrix]] } : matrix]
}

// ---- operands ----

function runText(n: MNode | undefined): string | null {
  return n?.k === 'r' && !n.nor ? n.text : null
}

function isStop(n: MNode | undefined): boolean {
  if (n?.k === 'r' && n.nor) return true
  const t = runText(n)
  return t !== null && OPERAND_STOPS.has(t)
}

/**
 * Big operators take the atoms after them up to the next relation, + or − at their
 * level as their operand (Word draws the operand inside m:nary/m:e); a function takes
 * the next atom, and a parenthesised group right after it. Right to left, so an inner
 * operator has its operand before an outer one takes it.
 */
function foldOperands(atoms: Row): Row {
  const row = [...atoms]
  for (let i = row.length - 1; i >= 0; i--) {
    const n = row[i]!
    if (n.k === 'nary' && n.e.length === 0) {
      let depth = 0
      let j = i + 1
      for (; j < row.length; j++) {
        const t = runText(row[j])
        if (t !== null && OPENERS.has(t)) depth++
        else if (t !== null && CLOSERS.has(t)) {
          if (depth === 0) break
          depth--
        } else if (depth === 0 && isStop(row[j])) break
      }
      row[i] = { ...n, e: row.splice(i + 1, j - i - 1) }
    } else if (n.k === 'func' && n.e.length === 0) {
      const next = row[i + 1]
      const t = runText(next)
      if (next === undefined || (t !== null && (NOT_ARGUMENTS.has(t) || t === '&'))) {
        row.splice(i, 1, ...n.fName)
        continue
      }
      let j = i + 2
      if (t !== null && OPENERS.has(t)) {
        // \sin(x + y): through the matching parenthesis
        let depth = 0
        for (j = i + 1; j < row.length; j++) {
          const u = runText(row[j])
          if (u !== null && OPENERS.has(u)) depth++
          else if (u !== null && CLOSERS.has(u) && --depth === 0) break
        }
        j = Math.min(j + 1, row.length)
      } else if (runText(row[i + 2]) === '(') {
        // \max_x f(x): the name and its parenthesised arguments
        let depth = 0
        for (j = i + 2; j < row.length; j++) {
          const u = runText(row[j])
          if (u !== null && OPENERS.has(u)) depth++
          else if (u !== null && CLOSERS.has(u) && --depth === 0) break
        }
        j = Math.min(j + 1, row.length)
      }
      row[i] = { ...n, e: row.splice(i + 1, j - i - 1) }
    }
  }
  return row
}
