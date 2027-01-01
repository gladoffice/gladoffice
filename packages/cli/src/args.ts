// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Recipe } from '@gladoffice/platform/recipes'
import { CliError, EXIT } from './result'

export interface ParsedArgs {
  positionals: string[]
  flags: Record<string, string | true>
  /** every value a repeated flag got, in order (`--to a --to b`); `flags` keeps the last */
  lists?: Record<string, string[]>
  /** set by `translate`: the ops themselves, in place of the file that --ops names */
  opsText?: string
  /** set by a batch: every file it reads, and its recipe, read once */
  batch?: { sources: string[]; recipe?: Recipe | undefined }
}

/**
 * `--key value`, `--key=value`, `--flag`, `-h`, `-o` for `--out`; a lone `--` ends flag parsing.
 * Any other `-x` is refused: kept as a positional, a misread option would leave a command
 * writing over its input.
 * Names in `booleans` never take a value, so `gladoffice --json info a.docx` keeps
 * `info` as the command.
 */
export function parseArgs(
  argv: readonly string[],
  booleans: ReadonlySet<string> = new Set(),
): ParsedArgs {
  const positionals: string[] = []
  const flags: Record<string, string | true> = {}
  const lists: Record<string, string[]> = {}
  const set = (key: string, value: string) => {
    flags[key] = value
    ;(lists[key] ??= []).push(value)
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] === '-o' ? '--out' : argv[i]
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1))
      break
    }
    if (arg === '-h') {
      flags.help = true
      continue
    }
    if (/^-[^-]/.test(arg))
      throw new CliError(EXIT.usage, `unknown option ${arg.split('=')[0]}`, undefined, {
        reason: 'unknown_option',
        suggestion:
          'options start with two dashes (only -h and -o, for --out, are short); a name that starts with a dash goes after --',
      })
    if (!arg.startsWith('--')) {
      positionals.push(arg)
      continue
    }
    const eq = arg.indexOf('=')
    if (eq !== -1) {
      const key = arg.slice(2, eq)
      const value = arg.slice(eq + 1)
      // A boolean flag has no value: --force=false used to store the string
      // 'false', which flagBool() read as merely "present" — the exact
      // overwrite the user asked not to do. Boolean flags reject =values
      // outright; everything else keeps the raw string.
      if (booleans.has(key)) {
        throw new CliError(
          EXIT.usage,
          // The parser has no --no-<flag> negation (--no-force would store
          // flags['no-force']=true and be silently ignored), so the message
          // must not suggest a spelling that does nothing.
          `--${key} is a boolean flag; use --${key}, not --${key}=<value>`,
          undefined,
          { reason: 'invalid_argument' },
        )
      }
      set(key, value)
      continue
    }
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (!booleans.has(key) && next !== undefined && next !== '-o' && !next.startsWith('--')) {
      set(key, next)
      i++
    } else {
      flags[key] = true
    }
  }
  return { positionals, flags, lists }
}

/** The warning codes the run of any command gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const ARGS_WARNING_CODES = ['option_ignored'] as const

/**
 * Watches which flags a command reads: the answer names the given ones nothing read, which
 * therefore changed nothing (docs/spec/agent-connector.md, Options without effect). A copy of
 * the flags reads them all, so a command that copies them names none.
 */
export function watchFlags(args: ParsedArgs): () => string[] {
  const unread = new Set(Object.keys(args.flags))
  for (const [name, given] of Object.entries(args.flags)) {
    let value = given
    Object.defineProperty(args.flags, name, {
      configurable: true,
      enumerable: true,
      get() {
        unread.delete(name)
        return value
      },
      set(next: string | true) {
        value = next
      },
    })
  }
  return () => [...unread]
}

/**
 * A value flag's value; undefined when it is not given. Given without a value (`--page`
 * last, or before another flag) it is refused: read as "not given" it could turn a one-page
 * call into a whole-document one.
 */
export function flagString(args: ParsedArgs, name: string): string | undefined {
  const v = args.flags[name]
  if (v === true)
    throw new CliError(EXIT.usage, `--${name} needs a value`, undefined, {
      reason: 'missing_argument',
    })
  return v
}

/** every value of a flag given once or more, in order */
export function flagStrings(args: ParsedArgs, name: string): string[] {
  const one = flagString(args, name)
  return args.lists?.[name] ?? (one === undefined ? [] : [one])
}

/** a time in seconds, 0 or more; absent, undefined */
export function flagSeconds(args: ParsedArgs, name: string): number | undefined {
  const raw = flagString(args, name)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0)
    throw new CliError(EXIT.usage, `--${name} must be seconds, 0 or more`, undefined, {
      reason: 'invalid_argument',
    })
  return n
}

export function flagBool(args: ParsedArgs, name: string): boolean {
  return args.flags[name] !== undefined
}
