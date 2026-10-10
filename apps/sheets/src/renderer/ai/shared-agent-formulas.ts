// SPDX-License-Identifier: Apache-2.0
import {
  LexerTreeBuilder,
  deserializeRangeWithSheet,
  generateStringWithSequence,
  sequenceNodeType,
  serializeRangeToRefString,
} from '@univerjs/engine-formula'

/** Captured names keyed by stable workbook sheet ID, never by display order. */
export type SheetNames = ReadonlyMap<string, string>

/**
 * Rebase only actual, local qualified references, using the same parser and
 * serializer as Univer's rename command. String literals, external workbooks,
 * unqualified references and other formula syntax remain byte-for-byte intact.
 * Never read/adopt live formula text while advancing an owned rename receipt.
 */
export function rebindFormula(
  formula: string,
  before: SheetNames,
  after: SheetNames,
  unitId: string,
): string {
  if ([...before].every(([id, name]) => after.get(id) === name)) return formula
  const lexer = new LexerTreeBuilder()
  try {
    const nodes = lexer.sequenceNodesBuilder(formula)
    if (!nodes) return formula
    let changed = false
    const rebound = nodes.map((node) => {
      if (typeof node === 'string' || node.nodeType !== sequenceNodeType.REFERENCE) return node
      const ref = deserializeRangeWithSheet(node.token)
      if (!ref.sheetName || (ref.unitId && ref.unitId !== unitId)) return node
      const sheet = [...before].find(
        ([, name]) => name.toLowerCase() === ref.sheetName.toLowerCase(),
      )
      const name = sheet && after.get(sheet[0])
      if (!sheet || !name || name === sheet[1]) return node
      changed = true
      return { ...node, token: serializeRangeToRefString({ ...ref, sheetName: name }) }
    })
    return changed
      ? `${formula.startsWith('=') ? '=' : ''}${generateStringWithSequence(rebound)}`
      : formula
  } finally {
    lexer.dispose()
  }
}
