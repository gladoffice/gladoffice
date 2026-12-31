// SPDX-License-Identifier: Apache-2.0
/**
 * Formula results where Univer's engine differs from Excel, fixed in live recalculation
 * (docs/spec/editors/spreadsheet.md, Formula results the corpus checks). Each executor replaces
 * Univer's own under the same name; the reference bound is a patch of Univer's reference class.
 *
 * - CEILING.MATH, FLOOR.MATH, CEILING.PRECISE and ISO.CEILING round to a multiple of the
 *   significance whose quotient Excel reads to 15 significant digits: 0.1 over a significance of
 *   0.0999999999999996 is one multiple, not two.
 * - AGGREGATE's COUNTA (function 3) skips error values when the option says so (2, 3, 6, 7).
 * - ROUND, ROUNDUP and ROUNDDOWN round the number read to 15 significant digits.
 * - VAR.S, VAR, STDEV.S and STDEV of fewer than two numbers are #DIV/0!.
 * - Beta-based distributions use a near-double-precision incomplete beta function and inverse.
 * - FORMULATEXT of a cell whose formula the editor shows as its cached value (a function Univer
 *   lacks, an array master) answers the file's formula, not #N/A.
 * - A reference past the sheet's grid (Univer sizes it to the data) is a reference, as anywhere in
 *   Excel's 1,048,576 x 16,384 cells; Univer answered #NAME?.
 * - SEARCH reads the wildcards `?`, `*` and `~`; Univer searched for the characters.
 * - ROWS and COLUMNS count all of a whole column or row; Univer counted the grid's.
 * - SUMPRODUCT of areas that differ in rows or columns is #VALUE!; Univer refused only both.
 * - VALUE reads a number in brackets as negative.
 * - CONVERT of a temperature is not rounded to two decimals.
 * - HYPERLINK keeps a number or logical friendly name as that value; MIRR at a rate of -100 % is
 *   #DIV/0!, not NaN. */
import {
  ALL_IMPLEMENTED_FUNCTIONS,
  BaseFunction,
  BaseReferenceObject,
  BooleanValueObject,
  ErrorType,
  ErrorValueObject,
  functionCompatibility,
  functionEngineering,
  functionFinancial,
  functionLookup,
  functionMath,
  functionText,
  functionStatistical,
  IFunctionService,
  NumberValueObject,
  StringValueObject,
  type ArrayValueObject,
  type BaseValueObject,
} from '@univerjs/engine-formula'

import { offsetInRule } from '@gladoffice/xlsx-gateway/glad/move-references'
import { betaPrecisionExecutors } from './formula-beta-precision'
import { builtin, elementwise, firstValue, isSingleCell } from './formula-functions'
import { INDEX_AS_RANGE_END, RELATIVE_NAME } from './formula-parser'
import { expandTables } from './table-references'
import type { UniverRuntime } from './univer-state'

/** Excel's last row and column index (0-based). */
const LAST_ROW = 1_048_575
const LAST_COLUMN = 16_383

/// The number of significances in a magnitude, read to 15 significant digits when that makes it
/// whole (Excel's quotient), else as computed.
function multiples(magnitude: number, significance: number): number {
  const quotient = magnitude / significance
  const read = Number(quotient.toPrecision(15))
  return Number.isInteger(read) ? read : quotient
}

const western = new TextDecoder('windows-1252').decode(
  Uint8Array.from({ length: 256 }, (_, i) => i),
)

class ExcelText extends BaseFunction {
  override minParams = 1
  override maxParams = 1
  override calculate(arg: BaseValueObject) {
    return elementwise([arg], (value) => {
      if (value.isError()) return value
      const said = value.isNull() ? '' : String(value.getValue())
      const text = value.isBoolean() ? said.toUpperCase() : said
      if (this.name === 'TRIM')
        return StringValueObject.create(text.replace(/ +/g, ' ').replace(/^ | $/g, ''))
      const invalid = () => ErrorValueObject.create(ErrorType.VALUE)
      if (this.name === 'CODE' || this.name === 'UNICODE') {
        if (!text) return invalid()
        const code = text.codePointAt(0)!
        const byte = western.indexOf(String.fromCodePoint(code))
        return NumberValueObject.create(this.name === 'UNICODE' ? code : byte < 0 ? 63 : byte)
      }
      const number = toNumber(value)
      if (number.isError()) return number
      const n = Math.trunc(+number.getValue())
      if (!(n >= 1 && n <= (this.name === 'CHAR' ? 255 : 0x10ffff))) return invalid()
      if (n >= 0xd800 && n <= 0xdfff) return ErrorValueObject.create(ErrorType.NA)
      return StringValueObject.create(this.name === 'CHAR' ? western[n]! : String.fromCodePoint(n))
    })
  }
}

type Rounding = 'ceiling' | 'floor'

/**
 * `number` rounded to a multiple of |significance|: up (ceiling) or down (floor) for a positive
 * number; for a negative one toward zero or away from it as Excel's mode says (CEILING.MATH: mode
 * 0 toward +∞; FLOOR.MATH: mode 0 toward −∞).
 */
export function roundToMultiple(
  rounding: Rounding,
  number: number,
  significance: number,
  mode = 0,
): number {
  if (number === 0 || significance === 0) return 0
  const step = Math.abs(significance)
  const count = multiples(Math.abs(number), step)
  if (number > 0) return (rounding === 'ceiling' ? Math.ceil(count) : Math.floor(count)) * step
  const awayFromZero = rounding === 'ceiling' ? mode !== 0 : mode === 0
  return -(awayFromZero ? Math.ceil(count) : Math.floor(count)) * step
}

const toNumber = (value: BaseValueObject): BaseValueObject =>
  value.isString() ? (value as StringValueObject).convertToNumberObjectValue() : value

class RoundToMultiple extends BaseFunction {
  override minParams = 1
  constructor(
    name: string,
    private readonly rounding: Rounding,
    withMode: boolean,
  ) {
    super(name)
    this.maxParams = withMode ? 3 : 2
  }

  override calculate(
    number: BaseValueObject,
    significance?: BaseValueObject,
    mode?: BaseValueObject,
  ): BaseValueObject {
    const args = [number, significance ?? NumberValueObject.create(1)]
    if (this.maxParams === 3) args.push(mode ?? NumberValueObject.create(0))
    for (const arg of args) if (arg.isError()) return arg
    return elementwise(args, (...values) => {
      const numbers = values.map(toNumber)
      const error = numbers.find((value) => value.isError())
      if (error) return error
      const [n, s, m] = numbers.map((value) => (value.isNull() ? 0 : +value.getValue()))
      return NumberValueObject.create(roundToMultiple(this.rounding, n!, s!, m ?? 0))
    })
  }
}

type DigitRounding = 'half' | 'up' | 'down'

/**
 * `number` rounded to `digits` decimals (left of the point when negative) as Excel's ROUND (half
 * away from zero), ROUNDUP (away from zero) and ROUNDDOWN (toward zero) do: on the number read to
 * 15 significant digits, so 2.675 is 2.68 and the binary noise past the 15th digit never decides.
 */
function roundDigits(rounding: DigitRounding, number: number, digits: number): number {
  if (number === 0 || !Number.isFinite(number)) return number
  const [mantissa, exponent] = Math.abs(number).toExponential(14).split('e')
  const significant = mantissa!.replace('.', '')
  // the 15 digits are significant × 10^shift
  const shift = Number(exponent) - 14
  const drop = -(shift + Math.trunc(digits))
  if (drop <= 0) return Number(`${number < 0 ? '-' : ''}${significant}e${shift}`)
  const kept = drop >= 15 ? 0 : Number(significant.slice(0, 15 - drop))
  const rest = drop >= 15 ? significant : significant.slice(15 - drop)
  const carry =
    rounding === 'half' ? drop <= 15 && rest[0]! >= '5' : rounding === 'up' && /[1-9]/.test(rest)
  const rounded = Number(`${kept + (carry ? 1 : 0)}e${-Math.trunc(digits)}`)
  return number < 0 ? -rounded : rounded
}

/// ROUND, ROUNDUP and ROUNDDOWN through `roundDigits`; Univer's checks and errors stay (its
/// rounding added an epsilon that carried at 12 decimals of 939.01382419233744).
const digitRounding = (name: string, rounding: DigitRounding): BaseFunction =>
  new (class extends builtin(functionMath, name) {
    override calculate(number: BaseValueObject, digits: BaseValueObject): BaseValueObject {
      return elementwise([number, digits], (n, d) => {
        const result = super.calculate(n, d) as BaseValueObject
        if (!result.isNumber() || !n.isNumber() || !d.isNumber()) return result
        return NumberValueObject.create(roundDigits(rounding, +n.getValue(), +d.getValue()))
      })
    }
  })(name)

const roundedText = (name: string) =>
  new (class extends builtin(functionText, name) {
    override calculate(
      number: BaseValueObject,
      digits = NumberValueObject.create(2) as BaseValueObject,
      ...options: BaseValueObject[]
    ) {
      return elementwise([number, digits, ...options], (n, d, ...rest) => {
        if (n.isNumber() && d.isNumber())
          n = NumberValueObject.create(roundDigits('half', +n.getValue(), +d.getValue()))
        const result = super.calculate(n, d, ...rest) as BaseValueObject
        return name === 'DOLLAR' && result.isString()
          ? StringValueObject.create(String(result.getValue()).trimEnd())
          : result
      })
    }
  })(name)

// Univer wraps B2>5 in an array, so aggregates skip it like a logical cell.
class Compare extends builtin(ALL_IMPLEMENTED_FUNCTIONS, 'COMPARE') {
  override calculate(left: BaseValueObject, right: BaseValueObject) {
    const result = super.calculate(left, right) as BaseValueObject
    return result.isArray() && isSingleCell(result) ? firstValue(result) : result
  }
}

const BuiltinAggregate = builtin(functionMath, 'AGGREGATE')

/// A reference whose iteration reads error cells as empty: AGGREGATE's COUNTA then skips them.
function withoutErrors(reference: BaseValueObject): BaseValueObject {
  return new Proxy(reference, {
    get(target, property, receiver) {
      if (property === 'iterator')
        return (
          callback: (value: BaseValueObject | null, row: number, column: number) => unknown,
        ) =>
          (target as unknown as BaseReferenceObject).iterator(
            (value, row, column) =>
              callback(value?.isError() ? null : (value ?? null), row, column) as boolean,
          )
      const value = Reflect.get(target, property, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

const scalar = (value: BaseValueObject): BaseValueObject | null =>
  value.isArray() ? null : firstValue(value)

class AggregateCountaSkipsErrors extends BuiltinAggregate {
  override calculate(
    functionNum: BaseValueObject,
    options: BaseValueObject,
    ...refs: BaseValueObject[]
  ): BaseValueObject {
    const fn = scalar(functionNum)
    const option = scalar(options)
    const ignoresErrors =
      fn !== null &&
      option !== null &&
      Math.floor(+fn.getValue()) === 3 &&
      [2, 3, 6, 7].includes(Math.floor(+option.getValue()))
    const references = ignoresErrors
      ? refs.map((ref) => (ref.isReferenceObject?.() ? withoutErrors(ref) : ref))
      : refs
    return super.calculate(functionNum, options, ...references) as BaseValueObject
  }
}

/// The numbers a sample statistic reads: a reference's or an array's number cells, any scalar.
function countNumbers(args: readonly BaseValueObject[]): number {
  let count = 0
  for (const arg of args) {
    const array = arg.isReferenceObject?.()
      ? (arg as unknown as BaseReferenceObject).toArrayValueObject()
      : arg.isArray()
        ? (arg as ArrayValueObject)
        : null
    if (!array) count += 1
    else
      array.iterator((value) => {
        if (value?.isNumber()) count += 1
      })
  }
  return count
}

const checked = (name: string) =>
  new (class extends builtin(ALL_IMPLEMENTED_FUNCTIONS, name) {
    override calculate(...args: BaseValueObject[]) {
      return elementwise(args, (...values) => {
        const result = super.calculate(...values) as BaseValueObject
        if (result.isError()) return result
        if (name === 'PROPER')
          return result.isBoolean()
            ? StringValueObject.create(result.getValue() ? 'True' : 'False')
            : result
        if (name === 'PERMUTATIONA')
          return result.getValue() === 0 ? ErrorValueObject.create(ErrorType.NUM) : result
        // relative R1C1 numbers are offsets, which may be zero or negative
        if (values[3] && !values[3].isNull() && !values[3].getValue()) return result
        const [row = 0, col = 0] = values.map((v) => Math.trunc(+v.getValue()))
        return row < 1 || row > LAST_ROW + 1 || col < 1 || col > LAST_COLUMN + 1
          ? ErrorValueObject.create(ErrorType.VALUE)
          : result
      })
    }
  })(name)

const logical = (name: string): BaseFunction =>
  new (class extends builtin(ALL_IMPLEMENTED_FUNCTIONS, name) {
    override calculate(...args: BaseValueObject[]) {
      return super.calculate(
        ...args.map((arg) => {
          if (!arg.isString()) return arg
          const text = String(arg.getValue()).toUpperCase()
          return text === 'TRUE' || text === 'FALSE'
            ? BooleanValueObject.create(text === 'TRUE')
            : ErrorValueObject.create(ErrorType.VALUE)
        }),
      )
    }
  })(name)

/// VAR.S, VAR, STDEV.S and STDEV of fewer than two numbers are #DIV/0! (Univer answered 0 when
/// the references held none).
const sampleStatistic = (list: unknown, name: string): BaseFunction =>
  new (class extends builtin(list, name) {
    override calculate(...args: BaseValueObject[]): BaseValueObject {
      const result = super.calculate(...args) as BaseValueObject
      return result.isNumber() && countNumbers(args) < 2
        ? ErrorValueObject.create(ErrorType.DIV_BY_ZERO)
        : result
    }
  })(name)

const WILDCARDS: Record<string, string> = { '?': '.', '*': '.*' }

class WildcardSearch extends builtin(functionText, 'SEARCH') {
  override calculate(
    find: BaseValueObject,
    within: BaseValueObject,
    start = NumberValueObject.create(1) as BaseValueObject,
  ): BaseValueObject {
    return elementwise([find, within, start], (what, text, from) => {
      const asked = `${what.getValue()}`
      if (what.isError() || !/[?*~]/.test(asked))
        return super.calculate(what, text, from) as BaseValueObject
      // an empty text is found where the search starts, after Univer's checks
      const at = super.calculate(StringValueObject.create(''), text, from) as BaseValueObject
      if (!at.isNumber()) return at
      const pattern = asked.replace(
        /~([?*~])|[?*]|[\\^$.+()[\]{}|]/g,
        (one, literal?: string) => WILDCARDS[one] ?? `\\${literal ?? one}`,
      )
      const skipped = +at.getValue() - 1
      const found = `${text.getValue()}`.slice(skipped).search(new RegExp(pattern, 'is'))
      return found < 0
        ? ErrorValueObject.create(ErrorType.VALUE)
        : NumberValueObject.create(skipped + found + 1)
    })
  }
}

/** ROWS or COLUMNS: a whole column has every row of a sheet, however few the grid holds. */
const lineCount = (name: 'ROWS' | 'COLUMNS'): BaseFunction => {
  const count = new (class extends builtin(functionLookup, name) {
    override calculate(of: BaseValueObject): BaseValueObject {
      if (!of.isReferenceObject?.()) return super.calculate(of) as BaseValueObject
      const reference = of as unknown as BaseReferenceObject
      const { startRow, startColumn } = reference.getRangeData()
      const lines =
        name === 'ROWS'
          ? Number.isNaN(startRow)
            ? LAST_ROW + 1
            : reference.getRowCount()
          : Number.isNaN(startColumn)
            ? LAST_COLUMN + 1
            : reference.getColumnCount()
      return NumberValueObject.create(lines)
    }
  })(name)
  count.needsReferenceObject = true
  return count
}

class SumproductOfEqualShapes extends builtin(functionMath, 'SUMPRODUCT') {
  override calculate(...args: BaseValueObject[]): BaseValueObject {
    const arrays = args.filter((arg) => arg.isArray()) as ArrayValueObject[]
    const odd = arrays.some(
      (array) =>
        array.getRowCount() !== arrays[0]!.getRowCount() ||
        array.getColumnCount() !== arrays[0]!.getColumnCount(),
    )
    return odd && !args.some((arg) => arg.isError())
      ? ErrorValueObject.create(ErrorType.VALUE)
      : (super.calculate(...args) as BaseValueObject)
  }
}

class ValueInBrackets extends builtin(functionText, 'VALUE') {
  override calculate(text: BaseValueObject): BaseValueObject {
    return elementwise([text], (one) => {
      const inner =
        one.isString() && /^\s*\(([^()+-]*\d[^()+-]*)\)\s*$/.exec(String(one.getValue()))
      if (!inner) return super.calculate(one) as BaseValueObject
      const amount = super.calculate(StringValueObject.create(inner[1]!)) as BaseValueObject
      return amount.isNumber() ? NumberValueObject.create(-amount.getValue()) : amount
    })
  }
}

/** Where water freezes on each scale, and its steps in one degree Celsius. */
const TEMPERATURES = new Map<string, readonly [zero: number, steps: number]>([
  ...['C', 'cel'].map((unit) => [unit, [0, 1]] as const),
  ...['F', 'fah'].map((unit) => [unit, [32, 1.8]] as const),
  ...['K', 'kel'].map((unit) => [unit, [273.15, 1]] as const),
  ['Rank', [491.67, 1.8]] as const,
  ['Reau', [0, 0.8]] as const,
])

class ExactConvert extends builtin(functionEngineering, 'CONVERT') {
  override calculate(number: BaseValueObject, from: BaseValueObject, to: BaseValueObject) {
    const result = super.calculate(number, from, to) as BaseValueObject
    const [a, b] = [from, to].map((unit) => TEMPERATURES.get(`${firstValue(unit).getValue()}`))
    if (!a || !b || !result.isNumber()) return result
    const degrees = +firstValue(number).getValue() - a[0]
    return NumberValueObject.create((degrees * b[1]) / a[1] + b[0])
  }
}

/// HYPERLINK keeps the type of its friendly name, as Excel and the headless engine do
/// (spreadsheet.md, Formula functions the headless engine adds): `HYPERLINK(url,42)` is the
/// number 42, so ISNUMBER and arithmetic read it alike. Univer made every friendly name linked
/// text; a text name still goes to it and keeps its link.
class TypedHyperlink extends builtin(functionLookup, 'HYPERLINK') {
  override calculate(url: BaseValueObject, label?: BaseValueObject): BaseValueObject {
    if (label && !firstValue(url).isError()) {
      const name = firstValue(label)
      if (name.isNumber() || name.isBoolean()) return name
    }
    return (label ? super.calculate(url, label) : super.calculate(url)) as BaseValueObject
  }
}

/// MIRR at a rate of -100 % is #DIV/0!, as the headless engine answers (Univer gave NaN for a
/// finance rate of -1), in a single result and in each element of an array result.
class MirrWithoutNaN extends builtin(functionFinancial, 'MIRR') {
  override calculate(...args: BaseValueObject[]): BaseValueObject {
    const result = super.calculate(...args) as BaseValueObject
    const finite = (value: BaseValueObject): BaseValueObject =>
      value.isNumber() && !Number.isFinite(Number(value.getValue()))
        ? ErrorValueObject.create(ErrorType.DIV_BY_ZERO)
        : value
    return result.isArray() ? (result as ArrayValueObject).mapValue(finite) : finite(result)
  }
}

class RelativeName extends builtin(functionLookup, 'INDIRECT') {
  override calculate(ref: BaseValueObject) {
    return super.calculate(
      StringValueObject.create(offsetInRule(String(ref.getValue()), this.row, this.column)),
    )
  }
}

/** Univer's own, whose step for one text its types keep private. */
type Indirect = new (name: string) => BaseFunction & {
  _handleSingleObject(ref: BaseValueObject, a1: number): BaseValueObject
}
/** INDIRECT of a table's name or columns (spreadsheet.md, Table references). */
class IndirectOfTables extends (builtin(functionLookup, 'INDIRECT') as unknown as Indirect) {
  override _handleSingleObject(ref: BaseValueObject, a1: number) {
    const text = String(ref.getValue())
    const cells = expandTables(text, undefined, (name) => !!this.getDefinedName(name))
    return cells === text
      ? super._handleSingleObject(ref, a1)
      : super._handleSingleObject(StringValueObject.create(cells), 1)
  }
}

/** INDEX as the end of a range, `B2:INDEX(B:B,K1)`. Univer finds the cells of such a range without
 *  the ones that say where INDEX points, and so missed a change of K1; of a function that gives an
 *  address, as OFFSET is one, it asks for them. */
class IndexAsRangeEnd extends builtin(functionLookup, 'INDEX') {
  override isAddress(): boolean {
    return true
  }
  override calculate(...args: BaseValueObject[]): BaseValueObject {
    const end = super.calculate(...args) as BaseValueObject
    // row 0 is the whole column, which Univer cannot join to a cell
    if (!end.isError() && !(end as unknown as BaseReferenceObject).isCell?.())
      throw new Error('no single cell')
    return end
  }
}

/** Univer sorts in place the rows it gets, which every other formula with the same range reads. */
class SortOfCopy extends builtin(functionLookup, 'SORT') {
  override calculate(from: BaseValueObject, ...how: BaseValueObject[]): BaseValueObject {
    const copy = from.isArray() ? (from as ArrayValueObject).mapValue((value) => value) : from
    return super.calculate(copy, ...how) as BaseValueObject
  }
}

/** The formula text of a cell the editor installed as its cached value, by sheet id and position. */
type KeptFormulaText = (sheetId: string, row: number, column: number) => string | undefined

const BuiltinFormulatext = builtin(functionLookup, 'FORMULATEXT')

class FormulatextOfKeptCells extends BuiltinFormulatext {
  constructor(
    name: string,
    private readonly kept: KeptFormulaText,
  ) {
    super(name)
  }

  override calculate(reference: BaseValueObject): BaseValueObject {
    const result = super.calculate(reference) as BaseValueObject
    if (!reference.isReferenceObject?.()) return result
    const ref = reference as unknown as BaseReferenceObject
    const sheetId = ref.getSheetId()
    const { startRow, startColumn } = ref.getRangePosition()
    const text = (row: number, column: number, value: BaseValueObject): BaseValueObject => {
      if (!value.isError() || `${value.getValue()}` !== ErrorType.NA) return value
      const formula = this.kept(sheetId, startRow + row, startColumn + column)
      if (!formula) return value
      return StringValueObject.create(formula.startsWith('=') ? formula : `=${formula}`)
    }
    if (!result.isArray()) return text(0, 0, result)
    return (result as ArrayValueObject).mapValue((value, row, column) => text(row, column, value))
  }
}

export function installFormulaExcelFixes(
  runtime: UniverRuntime,
  keptFormulaText: KeptFormulaText = () => undefined,
): { dispose(): void } {
  const service = runtime.univer.__getInjector().get(IFunctionService)
  const choose = new (builtin(functionLookup, 'CHOOSE'))('CHOOSE')
  const select = choose.calculate
  // Univer takes only the first cell of the chosen range when the index is a reference.
  choose.calculate = function (index, ...choices) {
    if (index.isReferenceObject() && isSingleCell(index)) index = firstValue(index)
    return select.call(this, index, ...choices)
  }
  const executors: BaseFunction[] = [
    choose,
    new Compare('COMPARE'),
    ...['PROPER', 'ADDRESS', 'PERMUTATIONA'].map(checked),
    logical('AND'),
    logical('OR'),
    ...['TRIM', 'CHAR', 'CODE', 'UNICHAR', 'UNICODE'].map((name) => new ExcelText(name)),
    new RoundToMultiple('CEILING.MATH', 'ceiling', true),
    new RoundToMultiple('FLOOR.MATH', 'floor', true),
    new RoundToMultiple('CEILING.PRECISE', 'ceiling', false),
    new RoundToMultiple('ISO.CEILING', 'ceiling', false),
    new RoundToMultiple('FLOOR.PRECISE', 'floor', false),
    new AggregateCountaSkipsErrors('AGGREGATE'),
    new FormulatextOfKeptCells('FORMULATEXT', keptFormulaText),
    roundedText('FIXED'),
    roundedText('DOLLAR'),
    digitRounding('ROUND', 'half'),
    digitRounding('ROUNDUP', 'up'),
    digitRounding('ROUNDDOWN', 'down'),
    ...betaPrecisionExecutors(),
    sampleStatistic(functionStatistical, 'VAR.S'),
    sampleStatistic(functionStatistical, 'STDEV.S'),
    sampleStatistic(functionCompatibility, 'VAR'),
    sampleStatistic(functionCompatibility, 'STDEV'),
    new WildcardSearch('SEARCH'),
    new ExactConvert('CONVERT'),
    lineCount('ROWS'),
    lineCount('COLUMNS'),
    new SumproductOfEqualShapes('SUMPRODUCT'),
    new ValueInBrackets('VALUE'),
    new TypedHyperlink('HYPERLINK'),
    new MirrWithoutNaN('MIRR'),
    new SortOfCopy('SORT'),
    new IndirectOfTables('INDIRECT'),
    new RelativeName(RELATIVE_NAME),
    new IndexAsRangeEnd(INDEX_AS_RANGE_END),
  ]
  const originals = executors.flatMap((executor) => {
    const Original = ALL_IMPLEMENTED_FUNCTIONS.find(([, name]) => name === executor.name)?.[0]
    return Original ? [new Original(executor.name)] : []
  })
  service.registerExecutors(...executors)
  // the builtins land on the engine plugin's ready, which may come later
  const timer = setTimeout(() => service.registerExecutors(...executors), 0)

  const prototype = BaseReferenceObject.prototype
  const isExceedRange = Object.getOwnPropertyDescriptor(prototype, 'isExceedRange')
  prototype.isExceedRange = function (this: BaseReferenceObject) {
    const { startRow, endRow, startColumn, endColumn } = this.getRangePosition()
    return startRow < 0 || startColumn < 0 || endRow > LAST_ROW || endColumn > LAST_COLUMN
  }
  return {
    dispose() {
      clearTimeout(timer)
      if (isExceedRange) Object.defineProperty(prototype, 'isExceedRange', isExceedRange)
      // these are not Univer's
      service.unregisterExecutors(
        'ISO.CEILING' as never,
        INDEX_AS_RANGE_END as never,
        RELATIVE_NAME as never,
      )
      service.registerExecutors(...originals)
    },
  }
}
