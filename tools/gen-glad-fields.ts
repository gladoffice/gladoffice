// SPDX-License-Identifier: Apache-2.0
/**
 * The fields a `.glad` document, page and element may have (docs/spec/editors/design.md, The
 * .glad file, Strict fields), read from the model's types (packages/artboard/src/types.ts)
 * and written to packages/artboard/src/export/glad-fields.ts, which the reader and the JSON
 * Schema use, with the keys of the objects nested in the fields in glad-nested-fields.ts
 * (`design check`'s unknown keys inside a field). `bun run gen:glad-fields`; a test checks the
 * files are current.
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('..', import.meta.url))
const source = `${root}packages/artboard/src/types.ts`
export const OUT = `${root}packages/artboard/src/export/glad-fields.ts`
export const NESTED_OUT = `${root}packages/artboard/src/export/glad-nested-fields.ts`

const IN_MEMORY = new Set(['createdAt', 'updatedAt', 'unknownFlyThrough'])
/** The fields of each level, from the model's types. */
export function gladFields(): {
  doc: string[]
  page: string[]
  common: string[]
  elements: Record<string, string[]>
  nested: Record<string, string[]>
} {
  const program = ts.createProgram([source], { strict: true, skipLibCheck: true, noEmit: true })
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(source)!
  const exported = (name: string) => {
    const symbol = checker
      .getExportsOfModule(checker.getSymbolAtLocation(file)!)
      .find((s) => s.name === name)!
    return checker.getDeclaredTypeOfSymbol(
      symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol,
    )
  }
  const names = (type: ts.Type) =>
    checker
      .getPropertiesOfType(type)
      .map((p) => p.name)
      .sort()
  const elements: Record<string, string[]> = {}
  const members = (exported('CanvasElement') as ts.UnionType).types
  for (const member of members) {
    const tag = checker.getTypeOfSymbol(checker.getPropertyOfType(member, 'type')!)
    const type = (tag as ts.StringLiteralType).value
    if (type !== 'unknown') elements[type] = names(member)
  }

  // The keys of the objects nested in the fields (docs/format/glad.md, Unknown fields inside
  // a field), by path: `doc.captions`, `doc.captions.cues[]`, `element.animation` (the fields
  // every element has), `image.filters` (a type's own). An object with an index signature
  // (`extensions`, a map keyed by id) is open and has no entry; a page or an element inside
  // a field is a level of its own, checked as one, so the walk stops there.
  const nested: Record<string, string[]> = {}
  const levels = new Set([exported('Page'), ...members])
  const walk = (type: ts.Type, path: string, depth: number): void => {
    if (depth > 8) return
    const parts = (type.isUnion() ? type.types : [type]).filter(
      (t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)),
    )
    for (const part of parts)
      if (checker.isArrayType(part) || checker.isTupleType(part)) {
        for (const item of checker.getTypeArguments(part as ts.TypeReference))
          walk(item, `${path}[]`, depth + 1)
      }
    const objects = parts.filter(
      (t) =>
        t.flags & ts.TypeFlags.Object &&
        !checker.isArrayType(t) &&
        !checker.isTupleType(t) &&
        !t.getCallSignatures().length,
    )
    if (!objects.length || objects.some((t) => levels.has(t))) return
    // a map (`Record<string, …>`, an index signature) takes any key
    if (objects.some((t) => checker.getIndexInfosOfType(t).length)) return
    const keys = new Set(objects.flatMap((t) => names(t)))
    if (!keys.size) return
    nested[path] = [...new Set([...(nested[path] ?? []), ...keys])].sort()
    for (const t of objects)
      for (const prop of checker.getPropertiesOfType(t))
        walk(checker.getTypeOfSymbol(prop), `${path}.${prop.name}`, depth + 1)
  }
  const fieldsOf = (type: ts.Type, owner: string, skip: Set<string> = new Set()) => {
    for (const prop of checker.getPropertiesOfType(type))
      if (!skip.has(prop.name) && !IN_MEMORY.has(prop.name) && prop.name !== 'extensions')
        walk(checker.getTypeOfSymbol(prop), `${owner}.${prop.name}`, 0)
  }
  const base = exported('ElementBase')
  const common = new Set(names(base))
  fieldsOf(exported('ArtboardDocument'), 'doc', new Set(['pages', 'masters']))
  fieldsOf(exported('Page'), 'page', new Set(['elements']))
  fieldsOf(base, 'element')
  for (const member of members) {
    const tag = checker.getTypeOfSymbol(checker.getPropertyOfType(member, 'type')!)
    const type = (tag as ts.StringLiteralType).value
    if (type !== 'unknown') fieldsOf(member, type, new Set([...common, 'children']))
  }

  return {
    // in memory only: the editor's edit stamps (design.md, No save times) and a fly-through of a kind
    // this version does not know, written back as `flyThrough` (fly-through.md, 1)
    doc: names(exported('ArtboardDocument')).filter((n) => !IN_MEMORY.has(n)),
    page: names(exported('Page')).filter((n) => !IN_MEMORY.has(n)),
    common: names(base),
    elements,
    nested: Object.fromEntries(
      Object.keys(nested)
        .sort()
        .map((key) => [key, nested[key]!]),
    ),
  }
}

export function gladFieldsSource(): { fields: string; nested: string } {
  const { doc, page, common, elements, nested } = gladFields()
  const list = (fields: string[]) => `[${fields.map((f) => `'${f}'`).join(', ')}]`
  return { fields: fieldsSource(), nested: nestedSource() }

  function nestedSource(): string {
    return [
      '// SPDX-License-Identifier: Apache-2.0',
      '// Generated by tools/gen-glad-fields.ts from packages/artboard/src/types.ts: do not edit.',
      '',
      '/**',
      ' * The keys of the objects nested in the fields, space-separated, by path (`doc.captions`,',
      " * `element.animation`, `image.filters`; `[]` is a list's item): a key outside them is a",
      ' * key the reader keeps and `gladoffice design check` warns about (glad-nested.ts; ',
      ' * docs/format/glad.md, Unknown keys inside a field).',
      ' */',
      'export const NESTED_FIELDS: Readonly<Record<string, string>> = {',
      ...Object.keys(nested).map((path) => `  '${path}': '${nested[path]!.join(' ')}',`),
      '}',
      '',
    ].join('\n')
  }

  function fieldsSource(): string {
    return [
      '// SPDX-License-Identifier: Apache-2.0',
      '// Generated by tools/gen-glad-fields.ts from packages/artboard/src/types.ts: do not edit.',
      '// The fields a .glad document, page and element may have (docs/spec/editors/design.md,',
      '// The .glad file, Strict fields); `extensions` is allowed at each level besides.',
      '',
      `export const DOC_FIELDS: readonly string[] = ${list(doc)}`,
      `export const PAGE_FIELDS: readonly string[] = ${list(page)}`,
      `export const COMMON_ELEMENT_FIELDS: readonly string[] = ${list(common)}`,
      'export const ELEMENT_FIELDS: Readonly<Record<string, readonly string[]>> = {',
      ...Object.keys(elements)
        .sort()
        .map((type) => `  ${type}: ${list(elements[type]!)},`),
      '}',
      '',
    ].join('\n')
  }
}

if (import.meta.main) {
  const { fields, nested } = gladFieldsSource()
  writeFileSync(OUT, fields)
  writeFileSync(NESTED_OUT, nested)
}
