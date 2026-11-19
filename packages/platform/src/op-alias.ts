// SPDX-License-Identifier: Apache-2.0
/**
 * Op and field aliases (docs/spec/agent-editors.md, Op aliases and unknown fields): one
 * normalizer that the CLI and every editor's own apply call before validating, so an op
 * sent under another casing, an alias or a field alias is read the same way everywhere and
 * answered under its canonical name. Browser-safe, no dependencies.
 */

/** What the normalizer reads from a catalogue entry (`OpEntry` has these fields). */
export interface OpAliasEntry {
  op: string
  /** other names of the op */
  aliases?: readonly string[]
  /** alias field → the field it stands for; a dotted key is a nested field, a `!` target a boolean inverted */
  fieldAliases?: Readonly<Record<string, string>>
}

export interface OpAliasOptions {
  /** a prefix every op name carries (pdf: `pdf_`), which a caller may leave out */
  prefix?: string
}

/** A catalogue's names ready for lookups. */
export interface OpAliasIndex {
  readonly entries: ReadonlyMap<string, OpAliasEntry>
  readonly aliases: ReadonlyMap<string, readonly string[]>
  readonly prefix?: string
}

/** `insertContent` → `insert_content` */
export const snakeCase = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()

/** `insert_content` → `insertContent` */
export const camelCase = (name: string): string =>
  name.replace(/_+([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase())

const cache = new WeakMap<object, OpAliasIndex>()

/** The lookup tables of a catalogue's ops; cached per `ops` array. */
export function opAliasIndex(
  ops: readonly OpAliasEntry[],
  options: OpAliasOptions = {},
): OpAliasIndex {
  const hit = cache.get(ops)
  if (hit && hit.prefix === options.prefix) return hit
  const entries = new Map(ops.map((e) => [e.op, e]))
  const aliases = new Map<string, string[]>()
  for (const e of ops)
    for (const alias of e.aliases ?? []) {
      const list = aliases.get(alias) ?? []
      if (!list.includes(e.op)) list.push(e.op)
      aliases.set(alias, list)
    }
  const index: OpAliasIndex = {
    entries,
    aliases,
    ...(options.prefix ? { prefix: options.prefix } : {}),
  }
  cache.set(ops, index)
  return index
}

/**
 * The canonical name `name` stands for: itself, an alias, the other casing, or (with a
 * prefix) the name without it. Undefined when nothing matches or two ops could be meant.
 */
export function canonicalOpName(index: OpAliasIndex, name: string): string | undefined {
  if (index.entries.has(name)) return name
  const direct = index.aliases.get(name)
  if (direct) return direct.length === 1 ? direct[0] : undefined
  const spellings = new Set([snakeCase(name), camelCase(name)])
  if (index.prefix && !name.startsWith(index.prefix))
    for (const s of [...spellings]) spellings.add(`${index.prefix}${snakeCase(s)}`)
  const hits = new Set<string>()
  for (const s of spellings) {
    if (index.entries.has(s)) hits.add(s)
    for (const op of index.aliases.get(s) ?? []) hits.add(op)
  }
  return hits.size === 1 ? [...hits][0] : undefined
}

type Fields = Record<string, unknown>

const isObject = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)

/** `op` with one field alias resolved; a copy along the path when something moves. */
function renameField(op: Fields, path: string[], target: string): Fields {
  const [key, ...rest] = path
  if (key === undefined || !(key in op)) return op
  if (rest.length) {
    const inner = op[key]
    if (!isObject(inner)) return op
    const next = renameField(inner, rest, target)
    return next === inner ? op : { ...op, [key]: next }
  }
  const invert = target.startsWith('!')
  const field = invert ? target.slice(1) : target
  if (field in op) return op
  const { [key]: value, ...others } = op
  return { ...others, [field]: invert && typeof value === 'boolean' ? !value : value }
}

/** The op in its canonical form: canonical name and fields; anything unresolvable stays as sent. */
export function normalizeOp(index: OpAliasIndex, raw: unknown): unknown {
  if (!isObject(raw) || typeof raw.op !== 'string') return raw
  const name = canonicalOpName(index, raw.op)
  if (!name) return raw
  let op: Fields = name === raw.op ? raw : { ...raw, op: name }
  const fieldAliases = index.entries.get(name)?.fieldAliases
  for (const [alias, target] of Object.entries(fieldAliases ?? {}))
    op = renameField(op, alias.split('.'), target)
  return op
}

/** Every op of a batch in its canonical form; anything but an array comes back as it is. */
export function normalizeOps<T>(index: OpAliasIndex, ops: T): T {
  if (!Array.isArray(ops)) return ops
  let changed = false
  const out = ops.map((raw) => {
    const op = normalizeOp(index, raw)
    if (op !== raw) changed = true
    return op
  })
  return (changed ? out : ops) as T
}
