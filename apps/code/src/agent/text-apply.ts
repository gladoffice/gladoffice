// SPDX-License-Identifier: Apache-2.0
import {
  didYouMean,
  normalizeOps,
  opAliasIndex,
  OpError,
  type OpFailure,
  schemaFieldError,
  signatureOf,
} from '@gladoffice/platform/op-catalog'
import { changeCase, changeLines } from '@gladoffice/tools-core/text'
import {
  OP_NAMES,
  OP_SCHEMAS,
  textOpCatalogBody,
  type TextFile,
  type TextOp,
  type TextOpName,
} from './text-ops'

/**
 * Runs the text ops (`text-ops.ts`). No DOM and no Node APIs. A file keeps its byte-order
 * mark, its line ending (LF or CRLF) and whether it ends with a newline; op text written with
 * \n takes the file's ending.
 */

/** Op text as lines: \r\n and \n both split; a trailing newline does not add an empty line. */
function linesOf(text: string): string[] {
  if (text === '') return []
  return text.replace(/\r?\n$/, '').split(/\r?\n/)
}

function parseOp(raw: unknown): TextOp {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OP_SCHEMAS)) {
    const guess = typeof name === 'string' ? didYouMean(name, OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${OP_NAMES.join(', ')}]`,
      'unknown_op',
      {
        supported: [...OP_NAMES],
        ...(guess ? { did_you_mean: guess } : {}),
      },
    )
  }
  const schema = textOpCatalogBody().ops.find((e) => e.op === name)!.schema!
  const usage = `Usage: ${name} ${signatureOf(schema)}`
  // a field the op does not take is refused, not dropped (docs/spec/agent-editors.md, Op aliases and unknown fields)
  const unknown = schemaFieldError(raw as Record<string, unknown>, schema, { usage })
  if (unknown) throw unknown
  const parsed = OP_SCHEMAS[name as TextOpName].safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    throw new OpError(`${issue.path.join('.') || name}: ${issue.message}`, 'op_rejected', { usage })
  }
  return parsed.data as TextOp
}

function checkLine(n: number, max: number, what: string): void {
  if (n > max)
    throw new OpError(`${what} ${n} out of range (1-${max})`, 'out_of_range', {
      valid_range: [1, max],
    })
}

interface Hunk {
  oldStart: number
  lines: { kind: ' ' | '-' | '+'; text: string }[]
}

function parseUnifiedDiff(diff: string): Hunk[] {
  const hunks: Hunk[] = []
  let current: Hunk | null = null
  const rows = diff.replace(/\r\n/g, '\n').split('\n')
  if (rows.at(-1) === '') rows.pop()
  for (const raw of rows) {
    const head = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(raw)
    if (head) {
      current = { oldStart: Number(head[1]), lines: [] }
      hunks.push(current)
      continue
    }
    if (!current) continue // headers (diff, index, ---, +++) before the first hunk
    if (raw.startsWith('\\')) continue // "\ No newline at end of file"
    const kind = raw[0]
    if (kind === ' ' || kind === '-' || kind === '+')
      current.lines.push({ kind, text: raw.slice(1) })
    else if (raw === '') current.lines.push({ kind: ' ', text: '' })
    else throw new OpError(`unexpected diff line: ${JSON.stringify(raw.slice(0, 60))}`)
  }
  if (!hunks.length) throw new OpError('no hunks (@@ -a,b +c,d @@) in the diff')
  return hunks
}

function spliceLines(
  file: TextFile,
  at: number,
  count: number,
  lines: string[],
  ends = lines.map(() => file.eol),
): void {
  file.lines.splice(at, count, ...lines)
  file.ends?.splice(at, count, ...ends)
}

function applyHunks(file: TextFile, hunks: Hunk[]): void {
  const out = file.lines
  let shift = 0
  for (const [i, h] of hunks.entries()) {
    const old = h.lines.filter((l) => l.kind !== '+').map((l) => l.text)
    const next = h.lines.filter((l) => l.kind !== '-').map((l) => l.text)
    // a pure insertion (@@ -n,0 …) goes after line n; any other hunk starts at line n
    const base = old.length === 0 ? h.oldStart : h.oldStart - 1
    const expected = Math.max(0, base + shift)
    const matches = (at: number) => old.every((t, k) => out[at + k] === t)
    let at = -1
    if (old.length === 0) at = Math.min(expected, out.length)
    else if (matches(expected)) at = expected
    else {
      // the hunk moved: take the nearest exact match of its old lines
      for (let d = 1; d <= out.length && at < 0; d++) {
        if (expected - d >= 0 && matches(expected - d)) at = expected - d
        else if (expected + d + old.length <= out.length && matches(expected + d)) at = expected + d
      }
    }
    if (at < 0) {
      throw new OpError(
        `hunk ${i + 1} (@@ -${h.oldStart}) does not match the text: its context and removed lines were not found`,
        'target_not_found',
      )
    }
    let oldLine = at
    const ends = h.lines.flatMap((line) => {
      if (line.kind === '+') return [file.eol]
      const end = file.ends?.[oldLine++] ?? file.eol
      return line.kind === ' ' ? [end] : []
    })
    spliceLines(file, at, old.length, next, ends)
    shift = at - base + next.length - old.length
  }
}

/** A match of replaceText: where it starts, its length and the text that replaces it. */
interface Found {
  at: number
  length: number
  replacement: string
}

function exactMatches(text: string, find: string, replacement: string): Found[] {
  const found: Found[] = []
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length))
    found.push({ at, length: find.length, replacement })
  return found
}

/**
 * The matches of a regular expression, as the editor's search panel finds them (`gmu`: ^
 * and $ at each line); `$1`, `$<name>`, `$&` and `$$` in the replacement are expanded.
 */
function regexMatches(text: string, find: string, replace: string): Found[] {
  let pattern: RegExp
  try {
    pattern = new RegExp(find, 'gmu')
  } catch (err) {
    throw new OpError(`find is not a regular expression: ${(err as Error).message}`)
  }
  return [...text.matchAll(pattern)].map((m) => ({
    at: m.index,
    length: m[0].length,
    replacement: replace.replace(/\$(\$|&|[1-9]\d?|<([^>]*)>)/g, (all, token: string, name) =>
      token === '$'
        ? '$'
        : token === '&'
          ? m[0]
          : name !== undefined
            ? (m.groups?.[name] ?? '')
            : Number(token) < m.length
              ? (m[Number(token)] ?? '')
              : all,
    ),
  }))
}

interface TextOpRecord {
  op: TextOpName
  lines: number
  changed: number
}

function languageTag(tag = 'en'): string {
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? 'en'
  } catch {
    throw new OpError(`language: "${tag}" is not a language tag such as en, de or zh-TW`)
  }
}

/** Runs `change` on the lines from..to; the lines it keeps keep their terminators. */
function changeRange(
  file: TextFile,
  op: { op: TextOpName; from?: number | undefined; to?: number | undefined },
  change: (lines: string[]) => string[],
): TextOpRecord {
  const from = op.from ?? 1
  const to = op.to ?? file.lines.length
  if (op.from !== undefined) checkLine(from, file.lines.length, 'line')
  if (op.to !== undefined) checkLine(to, file.lines.length, 'line')
  if (to < from && file.lines.length) throw new OpError(`to (${to}) is before from (${from})`)
  const before = file.lines.slice(from - 1, to)
  const after = change(before)
  const ends = file.ends?.slice(from - 1, to)
  let at = 0
  const kept =
    ends && after.length < before.length
      ? after.map((text) => {
          while (before[at] !== text) at++
          return ends[at++]!
        })
      : ends
  const changed =
    before.length - after.length || after.filter((text, i) => text !== before[i]).length
  file.lines = [...file.lines.slice(0, from - 1), ...after, ...file.lines.slice(to)]
  if (kept) file.ends = [...file.ends!.slice(0, from - 1), ...kept, ...file.ends!.slice(to)]
  // an empty last line without a line break is, once written, the line break of the one before
  if (!file.finalNewline && file.lines.at(-1) === '') {
    file.lines.pop()
    file.ends?.pop()
    file.finalNewline = file.lines.length > 0
  }
  return { op: op.op, lines: file.lines.length, changed }
}

function applyOne(file: TextFile, op: TextOp): TextOpRecord {
  const lines = file.lines
  switch (op.op) {
    case 'replaceLines': {
      if (op.to < op.from) throw new OpError(`to (${op.to}) is before from (${op.from})`)
      checkLine(op.to, lines.length, 'line')
      const next = linesOf(op.text)
      spliceLines(file, op.from - 1, op.to - op.from + 1, next)
      return { op: op.op, lines: lines.length, changed: Math.max(next.length, op.to - op.from + 1) }
    }
    case 'insert': {
      checkLine(op.line, lines.length + 1, 'line')
      const next = linesOf(op.text)
      spliceLines(file, op.line - 1, 0, next)
      return { op: op.op, lines: lines.length, changed: next.length }
    }
    case 'replaceText': {
      const text = lines.join('\n')
      const find = op.find.replace(/\r\n/g, '\n')
      const replace = op.replace.replace(/\r\n/g, '\n')
      const found = op.regex ? regexMatches(text, find, replace) : exactMatches(text, find, replace)
      const count = found.length
      if (count === 0)
        throw new OpError(
          `text not found: ${JSON.stringify(find.slice(0, 80))}`,
          'target_not_found',
        )
      if (count > 1 && !op.all) {
        throw new OpError(
          `text occurs ${count} times; add more context to find, or set "all": true`,
          'op_rejected',
        )
      }
      const starts: number[] = []
      let offset = 0
      for (const line of lines) {
        starts.push(offset)
        offset += line.length + 1
      }
      const matches: {
        first: number
        last: number
        from: number
        to: number
        replacement: string
      }[] = []
      let first = 0
      for (const { at, length, replacement } of found) {
        while (first + 1 < starts.length && starts[first + 1]! <= at) first++
        let last = first
        while (last + 1 < starts.length && starts[last + 1]! <= at + length) last++
        matches.push({
          first,
          last,
          from: at - starts[first]!,
          to: at + length - starts[last]!,
          replacement,
        })
      }
      for (const match of matches.reverse()) {
        const { first, last, from, to, replacement } = match
        const joined = lines[first]!.slice(0, from) + replacement + lines[last]!.slice(to)
        const next =
          joined === '' && first === 0 && last === lines.length - 1 ? [] : joined.split('\n')
        const ends = next.map(() => file.eol)
        if (next[0] === lines[first]) ends[0] = file.ends?.[first] ?? file.eol
        if (next.length && next.at(-1) === lines[last])
          ends[ends.length - 1] = file.ends?.[last] ?? file.eol
        spliceLines(file, first, last - first + 1, next, ends)
      }
      return { op: op.op, lines: file.lines.length, changed: count }
    }
    case 'applyDiff': {
      const hunks = parseUnifiedDiff(op.diff)
      applyHunks(file, hunks)
      return { op: op.op, lines: file.lines.length, changed: hunks.length }
    }
    case 'changeCase': {
      const tag = languageTag(op.language)
      return changeRange(file, op, (some) =>
        some.length ? changeCase(some.join('\n'), op.case, tag).split('\n') : [],
      )
    }
    case 'sortLines': {
      const tag = languageTag(op.language)
      return changeRange(file, op, (some) => changeLines.sorted(some, tag, op.descending))
    }
    case 'removeDuplicateLines':
      return changeRange(file, op, changeLines.withoutDuplicates)
    case 'removeEmptyLines':
      return changeRange(file, op, changeLines.withoutEmpty)
    case 'trimLines':
      return changeRange(file, op, changeLines.trimmed)
  }
}

/**
 * Runs a batch on a copy of `file`. Atomic: the first rejected op stops the batch
 * and comes back as a failure with its index; the input is untouched.
 */
export function applyTextOps(
  file: TextFile,
  given: unknown[],
): { file: TextFile; records: TextOpRecord[] } | { failure: OpFailure } {
  // another casing or an alias is read as the canonical op (docs/spec/agent-editors.md, Op aliases)
  const rawOps = normalizeOps(opAliasIndex(textOpCatalogBody().ops), given)
  const copy: TextFile = {
    ...file,
    lines: [...file.lines],
    ...(file.ends ? { ends: file.lines.map((_, i) => file.ends![i] ?? file.eol) } : {}),
  }
  const records: TextOpRecord[] = []
  for (let index = 0; index < rawOps.length; index++) {
    const name = String((rawOps[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      records.push(applyOne(copy, parseOp(rawOps[index])))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
    }
  }
  if (copy.lines.length && !file.lines.length && !file.finalNewline) copy.finalNewline = true
  return { file: copy, records }
}
