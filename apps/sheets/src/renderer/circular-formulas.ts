// SPDX-License-Identifier: Apache-2.0
// A formula whose result needs its own value is 0, as in Excel without iterative calculation, and
// what reads it is calculated from that 0 (docs/spec/editors/spreadsheet.md, Circular formulas).
// Univer ran each once, in an order that depends on the edit.
import {
  ErrorType,
  ErrorValueObject,
  FORMULA_REF_TO_ARRAY_CACHE,
  IFormulaDependencyGenerator,
  IFormulaRuntimeService,
  Interpreter,
  NumberValueObject,
  type ArrayValueObject,
  type BaseAstNode,
  type BaseReferenceObject,
  type BaseValueObject,
  type FormulaDependencyTree,
  type IDependencyManagerService,
} from '@univerjs/engine-formula'

import { firstValue, isSingleCell } from './formula-functions'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type Tree = FormulaDependencyTree

interface Generator {
  _checkIsCycleDependency(runList: Tree[]): boolean
  /// set by the patch of @univerjs/engine-formula while the run list is made
  _metCircle?: boolean
  _dependencyManagerService: IDependencyManagerService
  /// what OFFSET, INDIRECT and their like read
  _dependencyRTreeCacheForAddressFunction: { bulkSearch(at: unknown): Iterable<number> }
  _getTreeNode(tree: Tree): BaseAstNode
}

/** The strongly connected groups, each after every group it leads to (Tarjan). */
function groupsOf(trees: readonly Tree[], readersOf: (tree: Tree) => Tree[]) {
  const groups: { trees: Tree[]; circular: boolean }[] = []
  const ownReaders = new Set<Tree>()
  const lows = new Map<Tree, number>()
  const waiting: Tree[] = []
  for (const root of trees) {
    if (lows.has(root)) continue
    const path: { tree: Tree; index: number; readers: Tree[] }[] = []
    const enter = (tree: Tree) => {
      path.push({ tree, index: lows.size, readers: readersOf(tree) })
      lows.set(tree, lows.size)
      waiting.push(tree)
    }
    const reach = (tree: Tree, low: number) => lows.set(tree, Math.min(lows.get(tree)!, low))
    enter(root)
    while (path.length > 0) {
      const { tree, index, readers } = path.at(-1)!
      const reader = readers.pop()
      if (reader === tree) ownReaders.add(tree)
      if (reader) {
        if (lows.has(reader)) reach(tree, lows.get(reader)!)
        else enter(reader)
        continue
      }
      path.pop()
      if (path.length > 0) reach(path.at(-1)!.tree, lows.get(tree)!)
      if (lows.get(tree) !== index) continue
      const group = waiting.splice(waiting.lastIndexOf(tree))
      for (const done of group) lows.set(done, Infinity)
      groups.push({ trees: group, circular: group.length > 1 || ownReaders.has(tree) })
    }
  }
  return groups
}

/// What a cell not known yet may hold. A formula that gives the same with each does not need it:
/// a reference in the branch IF does not take, ROWS(A1:A5) in A1. The number is one that no
/// formula falls back to: IFERROR(A1,0) makes 0 of an empty cell and of an error.
/// Made on use, and whole: once V8 has seen a fraction in a NumberValueObject, it keeps every
/// number of the sheet the slower way (4,000 running sums: 15 % more time).
const unknowns = () => [
  null,
  ErrorValueObject.create(ErrorType.NA),
  NumberValueObject.create(72519),
]

/** What a result shows, to compare it with another. */
const shown = (value: BaseValueObject): string =>
  JSON.stringify(
    value.isArray()
      ? (value as ArrayValueObject)
          .getArrayValue()
          .map((row) => row.map((cell) => cell && !cell.isNull() && cell.getValue()))
      : !value.isNull() && value.getValue(),
  )

export function installCircularFormulas(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): void {
  const injector = runtime.univer.__getInjector()
  const generator = injector.get(IFormulaDependencyGenerator) as unknown as Generator
  const service = injector.get(IFormulaRuntimeService)
  const interpreter = injector.get(Interpreter)

  const enter = (tree: Tree) =>
    service.setCurrent(
      tree.row,
      tree.column,
      tree.rowCount,
      tree.columnCount,
      tree.subUnitId,
      tree.unitId,
    )
  const write = (tree: Tree, value: BaseValueObject | null) => {
    enter(tree)
    service.setRuntimeData(value ?? NumberValueObject.create(0))
    // an empty result is written as 0
    if (!value)
      service.getUnitData()[tree.unitId]?.[tree.subUnitId]?.setValue(tree.row, tree.column, {})
  }
  /** Its value now; null for one that comes later. */
  const resultOf = (tree: Tree): BaseValueObject | null => {
    const node = generator._getTreeNode(tree)
    if (interpreter.checkAsyncNode(node)) return null
    enter(tree)
    FORMULA_REF_TO_ARRAY_CACHE.clear()
    const { refOffsetX, refOffsetY } = tree
    const result = interpreter.execute({ node, refOffsetX, refOffsetY }) as BaseValueObject
    node.resetCalculationState()
    const value = result.isReferenceObject()
      ? (result as unknown as BaseReferenceObject).toArrayValueObject()
      : result
    return value.isArray() && !isSingleCell(value) ? value : firstValue(value)
  }

  const calculate = (readers: ReadonlyMap<Tree, Tree[]>) => {
    const group = [...readers.keys()]
    const tries = unknowns()
    const reads = new Map<Tree, Tree[]>(group.map((tree) => [tree, []]))
    for (const [tree, by] of readers) for (const reader of by) reads.get(reader)?.push(tree)
    const unknown = new Set(group)
    const queue = new Set(group)
    // one put back is met again at the end
    for (const tree of queue) {
      queue.delete(tree)
      let result: BaseValueObject | null = null
      const results = new Set<string | null>()
      for (const value of tries) {
        for (const read of reads.get(tree)!) if (unknown.has(read)) write(read, value)
        result = resultOf(tree)
        results.add(result && shown(result))
      }
      if (!result || results.size > 1) continue
      unknown.delete(tree)
      write(tree, result)
      for (const reader of readers.get(tree)!) if (unknown.has(reader)) queue.add(reader)
    }
    for (const tree of unknown) write(tree, NumberValueObject.create(0))
    FORMULA_REF_TO_ARRAY_CACHE.clear()
  }

  const original = generator._checkIsCycleDependency
  // Asked of the finished run list, which Univer takes from its end.
  generator._checkIsCycleDependency = function (runList) {
    // the search asks for every formula's readers once more: only where there is a circle
    if (!this._metCircle) return false
    this._metCircle = false
    if (stateRef.current?.file.iterate) return original.call(this, runList)
    const listed = new Map(runList.map((tree) => [tree.treeId, tree]))
    const readersOf = (tree: Tree) => {
      const at = tree.toRTreeItem()
      const readers: Tree[] = []
      for (const ids of [
        this._dependencyManagerService.searchDependency(at),
        this._dependencyRTreeCacheForAddressFunction.bulkSearch(at),
      ])
        for (const id of ids) {
          const reader = listed.get(id)
          if (reader) readers.push(reader)
        }
      return readers
    }
    const groups = groupsOf(runList, readersOf)
    if (!groups.some(({ circular }) => circular)) return false
    runList.length = 0
    for (const { trees, circular } of groups) {
      const cells = trees.filter((tree) => tree.featureId == null)
      if (!circular || cells.length === 0) {
        runList.push(...trees)
        continue
      }
      // the engine forgets them before it calculates
      const readers = new Map(cells.map((tree) => [tree, readersOf(tree)]))
      const features = trees.filter((tree) => tree.featureId != null)
      // a feature's step is the one that Univer leaves to a function
      const step = Object.assign(Object.create(cells[0]!) as Tree, {
        featureId: 'gladoffice.circular',
        getDirtyData() {
          calculate(readers)
          return { runtimeCellData: {}, dirtyRanges: {} }
        },
      })
      runList.push(...features, step)
    }
    // no second round of the whole list
    return false
  }
}
