// SPDX-License-Identifier: Apache-2.0
// The cells two references share, `H1:H3 A2:J2`, for the engine, whose lexer has no such operator
// (docs/spec/editors/spreadsheet.md, Reference operators).
import {
  BaseFunction,
  ErrorType,
  ErrorValueObject,
  type BaseReferenceObject,
  type BaseValueObject,
} from '@univerjs/engine-formula'
import {
  sharedCells,
  unionParts,
  withoutReferenceOperators,
} from '@gladoffice/xlsx-gateway/glad/reference-operators'
import { CROSSING } from './formula-parser'

/** The formula with the shared cells written out. Where the text does not tell them (a name, a
 *  table, a function, `$A$1:$A$9 A2:A3`, which is other cells in a filled formula) the engine asks
 *  CrossReference: the cell then depends on all of both, so it may not stand in one of them. */
export const withCrossings = (formula: string): string =>
  withoutReferenceOperators(
    formula,
    (left, right) =>
      sharedCells(left, right, { moves: true }) ??
      ([left, right].some((side) => (unionParts(side)?.length ?? 0) > 1)
        ? undefined
        : `${CROSSING}(${left},${right})`),
  )

export class CrossReference extends BaseFunction {
  override minParams = 2
  override maxParams = 2
  override needsReferenceObject = true
  override isAddress(): boolean {
    return true
  }
  override calculate(left: BaseValueObject, right: BaseValueObject): BaseValueObject {
    if (left.isError()) return left
    if (right.isError()) return right
    if (!left.isReferenceObject() || !right.isReferenceObject())
      return ErrorValueObject.create(ErrorType.VALUE)
    const [a, b] = [left, right] as unknown as [BaseReferenceObject, BaseReferenceObject]
    if (a.getSheetId() !== b.getSheetId()) return ErrorValueObject.create(ErrorType.VALUE)
    const [inA, inB] = [a.getRangePosition(), b.getRangePosition()]
    const range = {
      startRow: Math.max(inA.startRow, inB.startRow),
      endRow: Math.min(inA.endRow, inB.endRow),
      startColumn: Math.max(inA.startColumn, inB.startColumn),
      endColumn: Math.min(inA.endColumn, inB.endColumn),
    }
    if (range.startRow > range.endRow || range.startColumn > range.endColumn)
      return ErrorValueObject.create(ErrorType.NULL)
    return this.createReferenceObject(a, range) as unknown as BaseValueObject
  }
}
