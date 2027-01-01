// SPDX-License-Identifier: Apache-2.0
/**
 * The field, list, tab-stop, row-height, cover-page, alt-text, arrange, bookmark-delete and find-replace ops in the op catalog
 * (docs/spec/docs-shared-agent.md, List numbering, Laziness and budget): their names and keys
 * from Docs' first open, for the op list and the field checks. Their signatures, guide
 * recipes, checks and changes (`./more-ops`: field-ops, list-ops, tab-ops, table-row-ops, cover-op,
 * arrange-op) load on use: `executeTool` calls
 * `loadMoreOps` before an `apply_ops` call that holds one, as for the 3D ops
 * (model3d-op-catalog.ts), and the guide loads them before it answers.
 */
import type { Op, OpDef } from './ops'

/** what the catalog lists of an op before its code loads */
type MoreOpInfo = Pick<OpDef, 'name' | 'keys' | 'target'> & { signature?: string }

/** an op's checks and changes; `this` in validate is its catalog entry */
export interface MoreOpRun {
  validate(this: MoreOpInfo, op: Op, where: string): string | null
  apply: OpDef['apply']
}

const LEVEL_KEYS = ['format', 'text', 'start', 'indentLeft', 'hanging']

export const MORE_OP_INFO = {
  insertField: {
    name: 'insertField',
    keys: ['type', 'args', 'result', 'position', 'afterText'],
    target: 'required',
  },
  insertBookmark: {
    name: 'insertBookmark',
    keys: ['name', 'text', 'occurrence'],
    target: 'required',
  },
  updateFields: {
    name: 'updateFields',
    keys: ['scope'],
    target: 'none',
  },
  setListLevel: {
    name: 'setListLevel',
    keys: ['level'],
    target: 'required',
  },
  defineList: {
    name: 'defineList',
    keys: ['levels', 'headings'],
    // headings: true numbers the heading styles and takes no target
    target: 'optional',
  },
  editListLevel: {
    name: 'editListLevel',
    keys: ['level', ...LEVEL_KEYS],
    target: 'required',
  },
  setNumberingValue: {
    name: 'setNumberingValue',
    keys: ['mode', 'value'],
    target: 'required',
  },
  setTabStops: {
    name: 'setTabStops',
    keys: ['set', 'remove', 'clearAll'],
    target: 'required',
  },
  setTableRowHeight: {
    name: 'setTableRowHeight',
    keys: ['height', 'rule', 'rows'],
    target: 'required',
  },
  deleteTableCells: {
    name: 'deleteTableCells',
    keys: ['range', 'shift'],
    target: 'required',
  },
  setTableProperties: {
    name: 'setTableProperties',
    keys: ['align', 'rightToLeft', 'cellMargins', 'allowRowBreak'],
    target: 'required',
  },
  setCoverPage: {
    name: 'setCoverPage',
    keys: ['preset', 'subtitle', 'title', 'author'],
    target: 'none',
  },
  setAltText: {
    name: 'setAltText',
    keys: ['text', 'decorative', 'pictureIndex'],
    target: 'required',
  },
  arrangeObject: {
    name: 'arrangeObject',
    keys: ['order'],
    target: 'required',
  },
  deleteBookmark: {
    name: 'deleteBookmark',
    keys: ['name'],
    target: 'none',
  },
  // the agent's most used op: the model reads its signature before its code has loaded
  findReplace: {
    name: 'findReplace',
    keys: ['find', 'replace', 'matchCase', 'wholeWord', 'mode'],
    target: 'optional',
    signature:
      '{ op: "findReplace", find, replace, matchCase?, wholeWord?, mode?: "literal"|"wildcard"|"regex", target? }  // find & replace within one paragraph (table cells included), also across bold/italic runs (no cross-paragraph matching); the replacement takes the formatting of the run the match starts in — the right op for small in-place fixes; target narrows the scanned blocks (blockIndexes / scope:"selection" / nodeType), omitted = whole document, headers, footers, notes and text boxes included. Without mode and wholeWord, find and replace are plain text. With either, they follow the Replace dialog as find_text does: wholeWord = only whole words; mode wildcard = Word wildcards (? any character, * any run, @ one or more, [a-c], < word start, > word end, {n,m}, (…) groups) with \\1-\\9 in replace; mode regex = JavaScript regular expression with $1-$9 or $& in replace; ^t (tab) and ^& (the found text) work in every mode; matchCase defaults to true',
  },
} satisfies Record<string, MoreOpInfo>

let loaded: typeof import('./more-ops') | null = null

// setImageProperties' `position` writes the Position gallery's place, whose code loads with these
const placing = (op: Op) => op.op === 'setImageProperties' && op.position !== undefined

// a length typed with its unit may be in characters or lines, whose words load with these, as the
// drop cap does
const typedLength = (op: Op) =>
  op.op === 'setParagraphFormat' &&
  Object.entries(op).some(
    ([key, v]) => key === 'dropCap' || (/^(?:indent|space)/.test(key) && typeof v === 'string'),
  )

/** `ops` hold one of these ops, a `position`, a typed length or a drop cap, whose code has not loaded yet */
export const needsMoreOps = (ops: unknown): boolean =>
  !loaded &&
  Array.isArray(ops) &&
  ops.some(
    (op) =>
      !!op &&
      typeof op === 'object' &&
      (Object.hasOwn(MORE_OP_INFO, (op as Op).op) || placing(op as Op) || typedLength(op as Op)),
  )

export async function loadMoreOps(): Promise<void> {
  loaded ??= await import('./more-ops')
}

/** the Position gallery's place for setImageProperties, once loaded */
export const loadedPlace = () => loaded?.PICTURE_PLACE

/** setParagraphFormat's `dropCap`, once loaded */
export const loadedDropCap = () => loaded?.setDropCap

/** a typed length in characters or lines, once loaded; undefined for any other value */
export const loadedCharLine = (value: unknown) =>
  typeof value === 'string' ? loaded?.parseCharLine(value) : undefined

/** check_accessibility's answer (accessibility-tool.ts), which loads with these */
export async function accessibilityReport(
  ...args: Parameters<typeof import('./more-ops').accessibilityReport>
): Promise<string> {
  await loadMoreOps()
  return loaded!.accessibilityReport(...args)
}

/** the ops guide's recipes for these ops; none until their code has loaded */
export const moreOpRecipes = (): readonly string[] => loaded?.MORE_OP_RECIPES ?? []

/** The ops as the catalog registers them: until loaded, one is refused. */
export function moreOpDefs(): OpDef[] {
  return Object.values(MORE_OP_INFO).map((info: MoreOpInfo) => ({
    ...info,
    get signature() {
      return loaded?.MORE_OP_SIGNATURES[info.name] ?? info.signature ?? `{ op: "${info.name}", … }`
    },
    validate: (op, where) =>
      loaded
        ? loaded.MORE_OP_RUNS[info.name]!.validate.call(info, op, where)
        : `${where}: its code has not loaded`,
    apply(op, env) {
      if (!loaded) throw new Error(`${info.name}: its code has not loaded`)
      return loaded.MORE_OP_RUNS[info.name]!.apply(op, env)
    },
  }))
}
