// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Escaped-quote lexer fix. Univer's LexerTreeBuilder._nodeMaker emits
 * one sequence slot for the two characters of an escaped quote ("") inside a
 * string literal, and getSequenceNode treats slot index as character
 * position, so every node after an escape pair reports startIndex/endIndex
 * shifted left by the number of pairs before it (and STRING tokens drop a
 * quote). sheets-ui's normalizeFormulaString then splices the formula text
 * by those indices on commit, silently rewriting `="a"""&B1` into
 * `="a"""B11`; autofill's moveFormulaRefOffset and F4's
 * convertRefersToAbsolute misassemble the same way.
 *
 * The wrap re-scans the formula with the same quote/bracket state machine,
 * builds the slot→character map the lexer should have produced, and returns
 * cloned nodes with corrected indices and tokens. Formulas whose nodes
 * already reassemble to the source text pass through untouched.
 *
 * Newline fix. _nodeMaker flattens every CR/LF in the formula to a space so
 * line breaks between tokens act as whitespace — but that also rewrites
 * `="a"&CHAR(10)`-style literals typed with a real line break (Excel keeps
 * them; JP form templates build whole paragraphs this way), so the engine
 * evaluates and autofill/F4 rewrite the text with the break gone. The wrap
 * swaps CR/LF inside "..." for private guard characters before the lexer
 * sees the text and puts them back in every token it produced.
 *
 * Defined names. The lexer puts a name's definition in its place as text. It looks for the name
 * with the space after it or the minus before it (`Rate * 2`, `-Rate`: #NAME?), and
 * `Total * 2` with Total for `A1+A2` becomes `A1+A2 * 2`.
 *
 * A minus before a constant that is no number (`--"3"`, `-TRUE`, `-{1,2}`) is #NAME? to it; before a
 * parenthesis it is right.
 */
import {
  IDefinedNamesService,
  IFormulaDependencyGenerator,
  type FormulaDependencyGenerator,
  LexerNode,
  LexerTreeBuilder,
  type sequenceNodeType,
} from '@univerjs/engine-formula'

import { offsetFormula } from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  formatSheetQualifier,
  scanSheetReferences,
  sameSheetName,
} from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { fileNames, INDEX_AS_RANGE_END } from './formula-parser'
import { expandTables } from './table-references'
import { formulaNow, nameNow } from './moved-file-state'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export interface SequenceNodeLike {
  nodeType: sequenceNodeType
  token: string
  startIndex: number
  endIndex: number
}

export type SequenceEntry = SequenceNodeLike | string

/// Unicode noncharacters: never legitimate formula text, so a formula that
/// already contains one is left to the stock lexer rather than corrupted.
const CR_GUARD = '\uFDD0'
const LF_GUARD = '\uFDD1'
const GUARD_PATTERN = /[\uFDD0\uFDD1]/g

/// CR/LF inside "..." literals become guard characters; everything else is
/// untouched so _nodeMaker still flattens the between-token breaks.
export function guardLiteralNewlines(formula: string): string {
  // GUARD_PATTERN is global, so .test() starts at lastIndex and leaves it past
  // the match. Without the reset, the second guarded formula scanned from there,
  // missed its own guard character and was rewritten despite already carrying
  // one - the corruption this guard exists to prevent.
  GUARD_PATTERN.lastIndex = 0
  if (!/[\r\n]/.test(formula) || GUARD_PATTERN.test(formula)) return formula
  let out = ''
  let inDouble = false
  let inSingle = false
  let bracketDepth = 0
  for (let at = 0; at < formula.length; at += 1) {
    const char = formula[at]
    if (inDouble) {
      if (char === '\r') out += CR_GUARD
      else if (char === '\n') out += LF_GUARD
      else {
        out += char
        if (char === '"') {
          if (formula[at + 1] === '"') {
            out += '"'
            at += 1
          } else inDouble = false
        }
      }
      continue
    }
    out += char
    if (inSingle) {
      if (char === "'") {
        if (formula[at + 1] === "'") {
          out += "'"
          at += 1
        } else inSingle = false
      }
    } else if (char === '"' && bracketDepth === 0) {
      inDouble = true
    } else if (char === "'") {
      inSingle = true
    } else if (char === '[') {
      bracketDepth += 1
    } else if (char === ']' && bracketDepth > 0) {
      bracketDepth -= 1
    }
  }
  return out
}

function restoreGuards(text: string): string {
  return text.replace(GUARD_PATTERN, (guard) => (guard === CR_GUARD ? '\r' : '\n'))
}

/// Mirror of the guarded _nodeMaker's input preprocessing.
function formulaBody(formula: string): string {
  const flattened = restoreGuards(guardLiteralNewlines(formula).replace(/\r\n$|\r|\n/g, ' '))
  return flattened.startsWith('=') ? flattened.slice(1) : flattened
}

/// Slot index → character index in `body`, replicating the lexer's states:
/// an escaped "" inside a string yields one slot; '' inside a quoted sheet
/// name yields two; quotes are literal inside [table refs] and vice versa.
function buildSlotMap(body: string): number[] {
  const map: number[] = []
  let inDouble = false
  let inSingle = false
  let bracketDepth = 0
  for (let at = 0; at < body.length; at += 1) {
    const char = body[at]
    map.push(at)
    if (inDouble) {
      if (char === '"') {
        if (body[at + 1] === '"') at += 1
        else inDouble = false
      }
    } else if (inSingle) {
      if (char === "'") {
        if (body[at + 1] === "'") {
          map.push(at + 1)
          at += 1
        } else inSingle = false
      }
    } else if (char === '"' && bracketDepth === 0) {
      inDouble = true
    } else if (char === "'") {
      inSingle = true
    } else if (char === '[') {
      bracketDepth += 1
    } else if (char === ']' && bracketDepth > 0) {
      bracketDepth -= 1
    }
  }
  return map
}

export function fixSequenceNodes(
  formula: string,
  nodes: SequenceEntry[] | undefined | null,
): SequenceEntry[] | undefined | null {
  if (!nodes) return nodes
  const body = formulaBody(formula)
  const reassembled = nodes.map((node) => (typeof node === 'string' ? node : node.token)).join('')
  if (reassembled === body) return nodes
  const map = buildSlotMap(body)
  let changed = false
  const fixed = nodes.map((node) => {
    if (typeof node === 'string') return node
    const startIndex = map[node.startIndex]
    const boundary = map[node.endIndex + 1] ?? body.length
    if (startIndex === undefined) return node
    const endIndex = boundary - 1
    if (startIndex === node.startIndex && endIndex === node.endIndex) return node
    changed = true
    return { ...node, startIndex, endIndex, token: body.slice(startIndex, endIndex + 1) }
  })
  return changed ? fixed : nodes
}

interface LexerNodeLike {
  getToken(): string
  setToken(token: string): void
  getChildren(): (LexerNodeLike | string)[]
  setChildren(children: (LexerNodeLike | string)[]): void
  getParent(): LexerNodeLike | null | undefined
}

interface SequenceArrayEntry {
  segment: string
  currentString: string
}

type NodeMaker = (
  formula: string,
  sequenceArray?: SequenceArrayEntry[],
  matchCurrentNodeIndex?: number,
) => unknown

interface NameParam {
  readonly unitId: string
  getSheetName(unitId: string, sheetId: string): string
  getDirtyDefinedNameMap(): Record<string, Record<string, string> | undefined>
  getValueByName(
    unitId: string,
    name: string,
  ): { id: string; name: string; formulaOrRefString: string } | null
}

interface LexerInternals {
  _nodeMaker: NodeMaker
  _currentLexerNode: LexerNodeLike
  _squareBracketState: number
  getSequenceNode(sequence: SequenceArrayEntry[]): SequenceEntry[]
  _handleDefinedName(sequence: SequenceArrayEntry[], param: NameParam): unknown
}

function restoreTree(node: LexerNodeLike): void {
  node.setToken(restoreGuards(node.getToken()))
  node.setChildren(
    node.getChildren().map((child) => {
      if (typeof child === 'string') return restoreGuards(child)
      restoreTree(child)
      return child
    }),
  )
}

function wrapNodeMaker(lexer: LexerInternals): () => void {
  const original = lexer._nodeMaker
  lexer._nodeMaker = function (this: LexerInternals, formula, sequenceArray, matchIndex) {
    // Univer keeps it from a formula with a bracket too many, and misreads every one after it
    this._squareBracketState = 0
    const guarded = guardLiteralNewlines(formula)
    if (guarded === formula) return original.call(this, formula, sequenceArray, matchIndex)
    const firstNew = sequenceArray?.length ?? 0
    const result = original.call(this, guarded, sequenceArray, matchIndex)
    let top = this._currentLexerNode
    while (top?.getParent()) top = top.getParent() as LexerNodeLike
    if (top) restoreTree(top)
    for (const entry of sequenceArray?.slice(firstNew) ?? []) {
      entry.segment = restoreGuards(entry.segment)
      entry.currentString = restoreGuards(entry.currentString)
    }
    // matchCurrentNodeIndex mode returns [node, char] for the cursor position.
    if (Array.isArray(result) && typeof result[1] === 'string') {
      return [result[0], restoreGuards(result[1])]
    }
    return result
  }
  return () => {
    lexer._nodeMaker = original
  }
}

function namesApart(node: SequenceEntry): SequenceEntry | SequenceEntry[] {
  const parts = typeof node === 'string' ? null : /^(-?\s*)(\S.*?)(\s*)$/.exec(node.token)
  return parts?.[1] || parts?.[3]
    ? [parts[1]!, { ...(node as SequenceNodeLike), token: parts[2]! }, parts[3]!]
    : node
}

/** A definition as one operand: in parentheses when it has an operator outside a call. */
function asOperand(definition: string): string {
  const formula = definition.replace(/^=/, '')
  let outside = formula.replace(/"[^"]*"|'[^']*'/g, '')
  for (let calls = ''; calls !== outside;) {
    calls = outside
    outside = outside.replace(/\([^()]*\)/g, '')
  }
  return /[-+*/^&=<>%]/.test(outside) ? `(${formula})` : definition
}

function wrapDefinedNames(lexer: LexerInternals): () => void {
  const { _handleDefinedName: original, getSequenceNode: nodesOf } = lexer
  lexer._handleDefinedName = function (this: LexerInternals, sequence, param) {
    this.getSequenceNode = (entries) =>
      nodesOf.call(this, entries).flatMap((node, at, all) =>
        // a function, whatever name is spelt like it
        all[at + 1] === '(' && typeof node !== 'string' ? node.token : namesApart(node),
      )
    try {
      return original.call(this, sequence, {
        ...param,
        // Univer compares the sheet name with the qualifier, quotes included.
        getSheetName: (unitId, sheetId) =>
          formatSheetQualifier(param.getSheetName(unitId, sheetId)),
        getValueByName(unitId, name) {
          const found = param.getValueByName(unitId, name)
          return found && { ...found, formulaOrRefString: asOperand(found.formulaOrRefString) }
        },
      })
    } finally {
      this.getSequenceNode = nodesOf
    }
  }
  return () => {
    lexer._handleDefinedName = original
  }
}

/** Univer has one definition for a name of two sheets, and reads a relative reference in a name
 *  from A1, not from the cell that uses the name, nor one to the sheet that does (`!$A$1`). A name
 *  made here is as the person sees it work. */
function isMisread({ id, formulaOrRefString: says }: { id: string; formulaOrRefString: string }) {
  const isDoubled = fileNames.get(id)
  if (isDoubled === undefined) return false
  return isDoubled || offsetFormula(says, 1, 1) !== says || /(?<![\p{L}\d_'])!/u.test(says)
}

const MINUS_BEFORE_CONSTANT =
  /"(?:[^"]|"")*"|'(?:[^']|'')*'|-(\s*)("(?:[^"]|"")*"|\{[^}]*\}|(?:TRUE|FALSE)(?![\p{L}\p{N}_.(!]))/giu
const constantsApart = (formula: string) =>
  formula.replace(MINUS_BEFORE_CONSTANT, (all, space: string, constant?: string) =>
    constant ? `-${space}(${constant})` : all,
  )

function markRangeEnds(tree: LexerNode): void {
  const nodes = [tree]
  // no recursion: a sum of 2,000 cells is 2,000 levels deep
  for (const node of nodes) {
    const below = node.getChildren().filter((child) => child instanceof LexerNode)
    nodes.push(...below)
    if (node.getToken().trim() !== ':') continue
    for (const end of below.flatMap((side) => side.getChildren()))
      if (end instanceof LexerNode && end.getToken().trim().toUpperCase() === 'INDEX')
        end.setToken(INDEX_AS_RANGE_END)
  }
}

const CELL = /^\$?[A-Z]{1,3}\$?\d+$|[:!]/i

/**
 * What the engine computes: table references as cells, and a new tree each time. Parsing a LET or
 * LAMBDA changes its tree, so parsed again Univer's stored one computes another value, and Univer
 * notes neither of a name inside another nor of one it does not know that the formula has it.
 */
function wrapTreeBuilder(lexer: LexerTreeBuilder): () => void {
  const original = lexer.treeBuilder
  lexer.treeBuilder = function (formula, transformSuffix = true, param) {
    if (!transformSuffix) return original.call(this, formula, transformSuffix, param)
    const used = new Set<string>()
    const names = param as NameParam | undefined
    const isName = (name: string) => !!names?.getValueByName(names.unitId, name)
    const read = (text: string) => constantsApart(expandTables(text, used, isName))
    const dirty = names?.getDirtyDefinedNameMap()[names.unitId]
    const node = original.call(
      this,
      read(formula),
      transformSuffix,
      names &&
        ({
          ...names,
          // Univer builds anew a text that has a changed name in it, and every text has ''
          getDirtyDefinedNameMap: () => ({ [names.unitId]: { ...dirty, '': '1' } }),
          getValueByName(unitId: string, name: string) {
            const found = names.getValueByName(unitId, name)
            if (!found && !CELL.test(name)) used.add(name).add(name.toLowerCase())
            if (!found || isMisread(found)) return null
            used.add(found.name)
            return { ...found, formulaOrRefString: read(found.formulaOrRefString) }
          },
        } as never),
    )
    if (node instanceof LexerNode) {
      markRangeEnds(node)
      node.setDefinedNames([...new Set([...(node.getDefinedNames() ?? []), ...used])])
    }
    return node
  }
  return () => void (lexer.treeBuilder = original)
}

export function wrapLexer(lexer: LexerTreeBuilder): { dispose(): void } {
  const original = lexer.sequenceNodesBuilder.bind(lexer) as (
    formula: string,
  ) => SequenceEntry[] | undefined | null
  const wrapped = (formula: string) => fixSequenceNodes(formula, original(formula))
  ;(lexer as { sequenceNodesBuilder: typeof wrapped }).sequenceNodesBuilder = wrapped
  const unwrapNodeMaker = wrapNodeMaker(lexer as unknown as LexerInternals)
  const unwrapNames = wrapDefinedNames(lexer as unknown as LexerInternals)
  const unwrapTreeBuilder = wrapTreeBuilder(lexer)
  return {
    dispose() {
      delete (lexer as { sequenceNodesBuilder?: typeof wrapped }).sequenceNodesBuilder
      unwrapNodeMaker()
      unwrapNames()
      unwrapTreeBuilder()
    },
  }
}

/// Wrap the injector's LexerTreeBuilder singleton — sheets-ui (commit
/// normalization), sheets-formula-ui (highlight), and engine-formula
/// (autofill/F4 offset rewrites) all resolve the same instance.
export function installFormulaLexerFix(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  // in a workbook without names Univer does not say that a formula asks for one
  injector.get(IDefinedNamesService).getAllDefinedNamesIsEmpty = () => false
  // Univer indexes names by spelling alone and caches parsed formulas across sheets.
  const generator = injector.get(IFormulaDependencyGenerator) as FormulaDependencyGenerator
  const create = generator['_createFDtree']
  generator['_createFDtree'] = function (...args) {
    const tree = create.apply(this, args)
    const state = stateRef.current
    if (!state?.uninstalledDefinedNames.size) return tree
    const refs = scanSheetReferences(tree.formula, true)
    for (const { start, end, name, qualifier, external } of refs.reverse()) {
      if (!name || external || /^\s*\(/.test(tree.formula.slice(end))) continue
      const scope = state.file.sheets.findIndex(({ id }) =>
        qualifier ? sameSheetName(nameNow(state, id), qualifier.first) : id === tree.subUnitId,
      )
      for (const local of state.uninstalledDefinedNames) {
        if (local.sheetIndex !== scope || local.name.toLowerCase() !== name.toLowerCase()) continue
        tree.formula =
          tree.formula.slice(0, start) +
          asOperand(formulaNow(state, local.formula)) +
          tree.formula.slice(end)
      }
    }
    return tree
  }
  return wrapLexer(injector.get(LexerTreeBuilder))
}
