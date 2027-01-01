// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync, readSync, statSync } from 'node:fs'
import {
  unknownFieldMessage,
  normalizeOps,
  opAliasIndex,
  type GuideDomain,
  type OpAliasIndex,
} from '@gladoffice/platform/op-catalog'
import { flagString, type ParsedArgs } from './args'
import { resolveInput, type PathContext } from './fs'
import { MAX_TRANSFER_BYTES } from './mcp/files'
import { CliError, EXIT, type Warning } from './result'

/** Same ceiling as MCP file transfers: decks inline pictures as base64 in addPicture.bytes. */
export const MAX_OPS_BYTES = MAX_TRANSFER_BYTES
const STDIN_CHUNK_BYTES = 1024 * 1024

function throwIfOpsOverBudget(bytes: number, source: string): void {
  if (bytes > MAX_OPS_BYTES) {
    throw new CliError(
      EXIT.file,
      `ops input too large: ${source} is ${bytes} bytes (cap ${MAX_OPS_BYTES}); split into smaller batches`,
      { source, bytes, cap: MAX_OPS_BYTES },
      {
        reason: 'resource_limit',
        suggestion: 'split into smaller --ops batches',
      },
    )
  }
}

/** Reads a stream fd to its end, throwing as soon as the running total passes the cap. */
export function readOpsStream(fd: number, source: string): string {
  const chunks: Buffer[] = []
  const buf = Buffer.allocUnsafe(STDIN_CHUNK_BYTES)
  let total = 0
  for (;;) {
    const n = readSync(fd, buf, 0, STDIN_CHUNK_BYTES, null)
    if (n === 0) break
    total += n
    throwIfOpsOverBudget(total, source)
    chunks.push(Buffer.from(buf.subarray(0, n)))
  }
  return Buffer.concat(chunks, total).toString('utf-8')
}

/** `--ops <file>` or `--ops -` (stdin), or another such flag; returns the raw text and a label for error messages. */
export function readOpsInput(
  args: ParsedArgs,
  ctx: PathContext,
  flag = 'ops',
): { text: string; source: string } {
  if (args.opsText !== undefined) return { text: args.opsText, source: 'ops' }
  const spec = flagString(args, flag)
  if (!spec)
    throw new CliError(EXIT.usage, `missing --${flag} <file|->`, undefined, {
      reason: 'missing_argument',
    })
  if (spec === '-') return { text: readOpsStream(0, 'stdin'), source: 'stdin' }
  const path = resolveInput(spec, ctx)
  const size = statSync(path).size
  throwIfOpsOverBudget(size, path)
  return { text: readFileSync(path, 'utf-8'), source: path }
}

export function warnUnknownFields(
  warn: (warning: Warning) => void,
  value: object,
  fields: string[],
  path = '',
  suggestions?: Record<string, string>,
) {
  for (const key of Object.keys(value)) {
    if (fields.includes(key)) continue
    const suggestion = suggestions && Object.hasOwn(suggestions, key) ? suggestions[key] : undefined
    warn({
      code: 'unknown_field',
      message: unknownFieldMessage(key, fields, path) + '; ignored',
      ...(suggestion ? { suggestion } : {}),
    })
  }
}

export function parseOpsJson(
  text: string,
  source: string,
  warn?: (warning: Warning) => void,
): unknown[] | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new CliError(
      EXIT.usage,
      `${source}: not valid JSON (${(err as Error).message})`,
      undefined,
      { reason: 'invalid_json' },
    )
  }
  if (Array.isArray(parsed)) return parsed
  if (!parsed || typeof parsed !== 'object' || !('ops' in parsed) || !Array.isArray(parsed.ops))
    return null
  if (warn) warnUnknownFields(warn, parsed, ['ops'])
  return parsed.ops
}

/** `[op, …]` or `{ "ops": [op, …] }` from --ops text: a non-empty array, else a usage error. */
export function parseOpsArray(
  text: string,
  source: string,
  warn?: (warning: Warning) => void,
): unknown[] {
  const ops = parseOpsJson(text, source, warn)
  if (!ops?.length)
    throw new CliError(EXIT.usage, `${source}: expected a non-empty array of ops`, undefined, {
      reason: 'invalid_argument',
    })
  return ops
}

/** An op sent under another name, as the answer reports it: its index, the name sent and the canonical one. */
interface AliasedOp {
  index: number
  sent: string
  op: string
}

/**
 * The ops of a batch in their canonical form (docs/spec/agent-editors.md, Op aliases and
 * unknown fields): another casing, an alias, a pdf name without `pdf_` and field aliases
 * become the names the domain's catalogue gives, so the executor, the field checks and the
 * answer all see the canonical op. What matches nothing stays as sent, for `unknown_op`.
 * `aliased` lists the ops sent under another name, for the answer's `detail.aliased`.
 */
export async function canonicalOps<T>(
  sent: T[],
  domain: GuideDomain,
): Promise<{ ops: T[]; aliased: AliasedOp[] }> {
  const ops = normalizeOps(await aliasIndex(domain), sent)
  const aliased: AliasedOp[] = []
  ops.forEach((op, i) => {
    const from = nameOf(sent[i])
    const to = nameOf(op)
    if (from !== undefined && to !== undefined && from !== to)
      aliased.push({ index: i, sent: from, op: to })
  })
  return { ops, aliased }
}

/** a domain's names, read once per process: the catalogues do not change while it runs */
const indexes = new Map<GuideDomain, Promise<OpAliasIndex>>()

function aliasIndex(domain: GuideDomain): Promise<OpAliasIndex> {
  let index = indexes.get(domain)
  if (!index) {
    index = import('./commands/guide-run')
      .then(({ loadCatalog }) => loadCatalog(domain))
      .then((catalog) => opAliasIndex(catalog.ops, domain === 'pdf' ? { prefix: 'pdf_' } : {}))
      .catch((err: unknown) => {
        indexes.delete(domain)
        throw err
      })
    indexes.set(domain, index)
  }
  return index
}

const nameOf = (op: unknown): string | undefined =>
  op && typeof op === 'object' && typeof (op as { op?: unknown }).op === 'string'
    ? (op as { op: string }).op
    : undefined

/** `detail.aliased` when any op was sent under another name; nothing otherwise. */
export const aliasedDetail = (aliased: AliasedOp[]): { aliased?: AliasedOp[] } =>
  aliased.length ? { aliased } : {}
