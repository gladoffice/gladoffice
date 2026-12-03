// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Excel stores post-2007 function names in file formulas behind an
/// `_xlfn.` marker (worksheet-scope dynamic-array functions behind
/// `_xlfn._xlws.`) and shows the plain name in the UI. The sidecar strips
/// the markers on read; this restores them when a formula is serialized
/// back into sheet XML — without the marker Excel repairs the call to
/// #NAME?.

/// Functions Excel 2007 does not know, keyed by the marker they need.
const XLWS_FUNCTIONS = new Set(['FILTER', 'SORT'])

const XLFN_FUNCTIONS = new Set([
  // Excel 2010
  'AGGREGATE',
  'BETA.DIST',
  'BETA.INV',
  'BINOM.DIST',
  'BINOM.INV',
  'CEILING.PRECISE',
  'CHISQ.DIST',
  'CHISQ.DIST.RT',
  'CHISQ.INV',
  'CHISQ.INV.RT',
  'CHISQ.TEST',
  'CONFIDENCE.NORM',
  'CONFIDENCE.T',
  'COVARIANCE.P',
  'COVARIANCE.S',
  'ERF.PRECISE',
  'ERFC.PRECISE',
  'EXPON.DIST',
  'F.DIST',
  'F.DIST.RT',
  'F.INV',
  'F.INV.RT',
  'F.TEST',
  'FLOOR.PRECISE',
  'GAMMA.DIST',
  'GAMMA.INV',
  'GAMMALN.PRECISE',
  'HYPGEOM.DIST',
  'LOGNORM.DIST',
  'LOGNORM.INV',
  'MODE.MULT',
  'MODE.SNGL',
  'NEGBINOM.DIST',
  'NETWORKDAYS.INTL',
  'NORM.DIST',
  'NORM.INV',
  'NORM.S.DIST',
  'NORM.S.INV',
  'PERCENTILE.EXC',
  'PERCENTILE.INC',
  'PERCENTRANK.EXC',
  'PERCENTRANK.INC',
  'POISSON.DIST',
  'QUARTILE.EXC',
  'QUARTILE.INC',
  'RANK.AVG',
  'RANK.EQ',
  'STDEV.P',
  'STDEV.S',
  'T.DIST',
  'T.DIST.2T',
  'T.DIST.RT',
  'T.INV',
  'T.INV.2T',
  'T.TEST',
  'VAR.P',
  'VAR.S',
  'WEIBULL.DIST',
  'WORKDAY.INTL',
  'Z.TEST',
  // Excel 2013
  'ACOT',
  'ACOTH',
  'ARABIC',
  'BASE',
  'BINOM.DIST.RANGE',
  'BITAND',
  'BITLSHIFT',
  'BITOR',
  'BITRSHIFT',
  'BITXOR',
  'CEILING.MATH',
  'COMBINA',
  'COT',
  'COTH',
  'CSC',
  'CSCH',
  'DAYS',
  'DECIMAL',
  'ENCODEURL',
  'FILTERXML',
  'FLOOR.MATH',
  'FORMULATEXT',
  'GAMMA',
  'GAUSS',
  'IFNA',
  'IMCOSH',
  'IMCOT',
  'IMCSC',
  'IMCSCH',
  'IMSEC',
  'IMSECH',
  'IMSINH',
  'IMTAN',
  'ISFORMULA',
  'ISOWEEKNUM',
  'MUNIT',
  'NUMBERVALUE',
  'PDURATION',
  'PERMUTATIONA',
  'PHI',
  'RRI',
  'SEC',
  'SECH',
  'SHEET',
  'SHEETS',
  'SKEW.P',
  'UNICHAR',
  'UNICODE',
  'WEBSERVICE',
  'XOR',
  // Excel 2016
  'CONCAT',
  'FORECAST.ETS',
  'FORECAST.ETS.CONFINT',
  'FORECAST.ETS.SEASONALITY',
  'FORECAST.ETS.STAT',
  'FORECAST.LINEAR',
  'IFS',
  'MAXIFS',
  'MINIFS',
  'SWITCH',
  'TEXTJOIN',
  // Microsoft 365
  'BYCOL',
  'BYROW',
  'CHOOSECOLS',
  'CHOOSEROWS',
  'DROP',
  'EXPAND',
  'HSTACK',
  'IMAGE',
  'ISOMITTED',
  'LAMBDA',
  'LET',
  'MAKEARRAY',
  'MAP',
  'RANDARRAY',
  'REDUCE',
  // Excel 2024 (regular expressions)
  'REGEXEXTRACT',
  'REGEXREPLACE',
  'REGEXTEST',
  'SCAN',
  'SEQUENCE',
  'SORTBY',
  'STOCKHISTORY',
  'TAKE',
  'TEXTAFTER',
  'TEXTBEFORE',
  'TEXTSPLIT',
  'TOCOL',
  'TOROW',
  'UNIQUE',
  'VSTACK',
  'WRAPCOLS',
  'WRAPROWS',
  'XLOOKUP',
  'XMATCH',
  // Storage forms of the @ implicit-intersection and # spill operators.
  'SINGLE',
  'ANCHORARRAY',
])

/// Functions whose result spills into neighbouring cells. Excel 365 only
/// spills a stored formula that is marked as a dynamic array (`t="array"` on
/// the <f> plus `cm="1"` on the cell); an unmarked call is read as `@FILTER`
/// and returns one value.
const SPILL_FUNCTIONS = new Set([
  'BYCOL',
  'BYROW',
  'CHOOSECOLS',
  'CHOOSEROWS',
  'DROP',
  'EXPAND',
  'FILTER',
  'HSTACK',
  'MAKEARRAY',
  'MAP',
  'RANDARRAY',
  'SCAN',
  'SEQUENCE',
  'SORT',
  'SORTBY',
  'TAKE',
  'TEXTSPLIT',
  'TOCOL',
  'TOROW',
  'UNIQUE',
  'VSTACK',
  'WRAPCOLS',
  'WRAPROWS',
])

interface FormulaCall {
  start: number
  end: number
  name: string
  marked: boolean
}

function isNameCharacter(character: string): boolean {
  return (
    character === '_' ||
    character === '.' ||
    character === '\\' ||
    character === '$' ||
    /[\p{L}\p{N}]/u.test(character)
  )
}

function quotedEnd(formula: string, start: number): number {
  const quote = formula[start]
  let index = start + 1
  while (index < formula.length) {
    if (formula[index] === quote) {
      if (formula[index + 1] === quote) {
        index += 2
        continue
      }
      return index + 1
    }
    index += 1
  }
  return formula.length
}

function functionCalls(formula: string): FormulaCall[] {
  const calls: FormulaCall[] = []
  let cursor = 0
  while (cursor < formula.length) {
    const character = formula[cursor]!
    if (character === '"' || character === "'") {
      cursor = quotedEnd(formula, cursor)
      continue
    }
    const codePoint = formula.codePointAt(cursor)!
    const symbol = String.fromCodePoint(codePoint)
    if (!isNameCharacter(symbol)) {
      cursor += symbol.length
      continue
    }
    const start = cursor
    let end = cursor
    while (end < formula.length) {
      const current = String.fromCodePoint(formula.codePointAt(end)!)
      if (!isNameCharacter(current)) break
      end += current.length
    }
    let after = end
    while (after < formula.length && /\s/.test(formula[after]!)) after += 1
    if (formula[after] === '(') {
      const token = formula.slice(start, end)
      const marked = /^_xlfn\.(?:_xlws\.)?/i.test(token) || /^_xlws\./i.test(token)
      const name = token.replace(/^_xlfn\.(?:_xlws\.)?/i, '').replace(/^_xlws\./i, '')
      calls.push({ start, end, name, marked })
    }
    cursor = end
  }
  return calls
}

/// Functions that spill only when an argument is a range or an array (Excel 2024's regular
/// expressions); a single value gives a single result.
const ELEMENT_WISE_FUNCTIONS = new Set(['REGEXEXTRACT', 'REGEXREPLACE', 'REGEXTEST'])

/// The call's top-level arguments as written, string literals and quoted sheet names
/// blanked (`""`, `''`).
function callArguments(formula: string, call: FormulaCall): string[] {
  const args: string[] = []
  let current = ''
  let depth = 0
  let cursor = formula.indexOf('(', call.end)
  while (cursor >= 0 && cursor < formula.length) {
    const character = formula[cursor]!
    if (character === '"' || character === "'") {
      const end = quotedEnd(formula, cursor)
      current += character + character
      cursor = end
      continue
    }
    if (character === '(' || character === '{') {
      if (depth++ > 0) current += character
    } else if (character === ')' || character === '}') {
      if (--depth === 0) {
        args.push(current)
        return args
      }
      current += character
    } else if (character === ',' && depth === 1) {
      args.push(current)
      current = ''
    } else current += character
    cursor += 1
  }
  args.push(current)
  return args
}

const ERROR_LITERAL =
  /#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA|SPILL!|CALC!|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!)/gi
const CELL = /^\$?[A-Za-z]{1,3}\$?\d+$/
const SPILL_REFERENCE = /[\p{L}\p{N}_$)]#/u
const NAME = /[\p{L}_\\$][\p{L}\p{N}_.$]*/gu

/// Functions that return one value whatever their arguments (an aggregate, a count, a join).
const SCALAR_FUNCTIONS = new Set([
  'AND',
  'AVERAGE',
  'AVERAGEA',
  'COLUMNS',
  'CONCAT',
  'COUNT',
  'COUNTA',
  'COUNTBLANK',
  'MAX',
  'MAXA',
  'MEDIAN',
  'MIN',
  'MINA',
  'NOW',
  'OR',
  'PI',
  'PRODUCT',
  'RAND',
  'ROWS',
  'STDEV',
  'STDEV.P',
  'STDEV.S',
  'SUM',
  'SUMPRODUCT',
  'SUMSQ',
  'TEXTJOIN',
  'TODAY',
  'VAR',
  'VAR.P',
  'VAR.S',
  'XOR',
])

/// Functions that answer element by element, or return one of their arguments: one value for
/// single values, an array when an argument is a range or an array (`UPPER(A1:A2)`,
/// `IF(B1,A1:A2,0)`).
const LIFTED_FUNCTIONS = new Set([
  ...ELEMENT_WISE_FUNCTIONS,
  'ABS',
  'CHOOSE',
  'IF',
  'IFERROR',
  'IFNA',
  'IFS',
  'SWITCH',
  'CLEAN',
  'CODE',
  'EXACT',
  'INT',
  'LEFT',
  'LEN',
  'LOWER',
  'MID',
  'N',
  'NOT',
  'PROPER',
  'REPT',
  'RIGHT',
  'ROUND',
  'ROUNDDOWN',
  'ROUNDUP',
  'SUBSTITUTE',
  'T',
  'TEXT',
  'TRIM',
  'UPPER',
  'VALUE',
])

/// The index after the call's closing parenthesis.
function callEnd(formula: string, call: FormulaCall): number {
  let depth = 0
  let cursor = formula.indexOf('(', call.end)
  while (cursor >= 0 && cursor < formula.length) {
    const character = formula[cursor]!
    if (character === '"' || character === "'") {
      cursor = quotedEnd(formula, cursor)
      continue
    }
    if (character === '(') depth += 1
    else if (character === ')' && --depth === 0) return cursor + 1
    cursor += 1
  }
  return formula.length
}

/// True when a call's result may be a range or an array: a function that always returns one
/// value is not; an element-wise one is when one of its arguments is; any other (OFFSET,
/// INDIRECT, INDEX, IF, a dynamic-array function, a function of the workbook's own) may be.
function callMayBeArray(formula: string, call: FormulaCall): boolean {
  const name = call.name.toUpperCase()
  // TEXTJOIN's ignore_empty takes one value: an array there lifts the call (its delimiter
  // may be a list Excel cycles through, `TEXTJOIN(A1:B1,…)`, still one value)
  if (name === 'TEXTJOIN') {
    const ignoreEmpty = callArguments(formula, call)[1]
    return ignoreEmpty !== undefined && mayBeArray(ignoreEmpty)
  }
  if (SCALAR_FUNCTIONS.has(name)) return false
  if (!LIFTED_FUNCTIONS.has(name)) return true
  const args = callArguments(formula, call)
  return args.some(mayBeArray) || (name === 'REGEXEXTRACT' && extractsSeveral(args))
}

/// True when an argument may be a range or an array: a call that may return one
/// (callMayBeArray), a range (`:`), an array constant (`{`), a spill reference (`A1#`), or a
/// bare name, which a LET or the workbook may bind to a range (Excel spills then; a single
/// value spills as one cell).
function mayBeArray(arg: string): boolean {
  const written = arg.replace(ERROR_LITERAL, '0')
  // each top-level call is read by what it returns, then stands as a single value
  let text = ''
  let cursor = 0
  for (const call of functionCalls(written)) {
    if (call.start < cursor) continue // inside a call already read
    if (callMayBeArray(written, call)) return true
    text += `${written.slice(cursor, call.start)}0`
    cursor = callEnd(written, call)
  }
  text += written.slice(cursor)
  if (text.includes(':') || text.includes('{') || SPILL_REFERENCE.test(text)) return true
  for (const match of text.matchAll(NAME)) {
    const name = match[0]
    const before = text[match.index - 1] ?? ''
    const after = text.slice(match.index + name.length).trimStart()[0] ?? ''
    if (/[\p{N}.!]/u.test(before) || after === '!') continue // a number, a sheet name
    if (after === '(') {
      if (/^(?:_xlfn\.)?ANCHORARRAY$/i.test(name)) return true
      continue
    }
    if (CELL.test(name) || /^(?:TRUE|FALSE)$/i.test(name)) continue
    return true
  }
  return false
}

/// REGEXEXTRACT's return_mode other than 0: every match (1) or the capture groups (2).
function extractsSeveral(args: readonly string[]): boolean {
  const mode = args[2]?.trim()
  return mode !== undefined && mode !== '' && mode !== '0'
}

export function spillsDynamicArray(formula: string): boolean {
  return (
    functionCalls(formula).some((call) => {
      const name = call.name.toUpperCase()
      if (SPILL_FUNCTIONS.has(name)) return true
      if (!ELEMENT_WISE_FUNCTIONS.has(name)) return false
      const args = callArguments(formula, call)
      return args.some(mayBeArray) || (name === 'REGEXEXTRACT' && extractsSeveral(args))
    }) || returnsSpillReference(formula)
  )
}

/// True when a spill reference (`F2#`, `Sheet1!F2#`) stands outside every
/// function call, so the formula's own result spills. Inside a call
/// (`ROWS(F2#)`) the function consumes the array. Error literals (`#N/A`),
/// strings, quoted sheet names and bracketed references are not spill
/// references.
function returnsSpillReference(formula: string): boolean {
  const parens: boolean[] = [] // true for a call's parenthesis, false for a group
  let cursor = 0
  while (cursor < formula.length) {
    const character = formula[cursor]!
    if (character === '"' || character === "'") {
      cursor = quotedEnd(formula, cursor)
      continue
    }
    if (character === '[') {
      let depth = 0
      while (cursor < formula.length) {
        if (formula[cursor] === '[') depth += 1
        else if (formula[cursor] === ']' && --depth === 0) break
        cursor += 1
      }
      cursor += 1
      continue
    }
    if (character === '(') {
      parens.push(cursor > 0 && isNameCharacter(formula[cursor - 1]!))
    } else if (character === ')') {
      parens.pop()
    } else if (
      character === '#' &&
      cursor > 0 &&
      isNameCharacter(formula[cursor - 1]!) &&
      !parens.includes(true)
    ) {
      return true
    }
    cursor += 1
  }
  return false
}

/// Prefixes future-function calls with their storage markers, outside
/// string literals. Marked calls store the canonical uppercase name.
export function withFutureFunctionMarkers(formula: string): string {
  let out = ''
  let cursor = 0
  for (const call of functionCalls(formula)) {
    out += formula.slice(cursor, call.start)
    const token = formula.slice(call.start, call.end)
    const canonical = call.name.toUpperCase()
    if (call.marked) {
      out += token
    } else if (XLWS_FUNCTIONS.has(canonical)) {
      out += `_xlfn._xlws.${canonical}`
    } else if (XLFN_FUNCTIONS.has(canonical)) {
      out += `_xlfn.${canonical}`
    } else {
      out += token
    }
    cursor = call.end
  }
  return out + formula.slice(cursor)
}
