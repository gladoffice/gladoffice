// SPDX-License-Identifier: Apache-2.0
// Strict tool inputs: every MCP tool advertises `additionalProperties: false`, and a call
// with a parameter the tool does not have is refused before anything runs
// (docs/spec/ai.md, Outside agents: CLI and MCP). A misspelt `dry_run` must never turn a
// trial into an edit in place.
import { z } from 'zod'
import { EXIT, type JsonError } from '../result'
import { didYouMean } from '../suggest'
import type { ZodShape } from './tools'

/**
 * The tool's input schema. The zod object lets extra keys through so the handler can answer
 * with a structured `unknown_parameter` error (the SDK's own message is plain text); the
 * advertised JSON schema is strict.
 */
export function strictInput<S extends ZodShape>(shape: S): z.ZodObject<S> {
  // typed as the plain object: the handler checks the extra keys before it reads any
  return z
    .object(shape)
    .catchall(z.unknown())
    .meta({ additionalProperties: false }) as unknown as z.ZodObject<S>
}

/** The `unknown_parameter` error for keys of `args` outside `known`, or undefined when every key is known. */
export function unknownParameters(
  tool: string,
  args: Record<string, unknown> | undefined,
  known: Iterable<string>,
): JsonError | undefined {
  const names = [...known]
  const unknown = Object.keys(args ?? {}).filter((key) => !names.includes(key))
  if (!unknown.length) return undefined
  const guess = didYouMean(unknown[0]!, names)
  const list = names.length ? names.join(', ') : 'none'
  return {
    status: 'error',
    command: tool,
    code: EXIT.usage,
    error: 'unknown_parameter',
    message: `unknown parameter${unknown.length > 1 ? 's' : ''} for ${tool}: ${unknown.join(', ')}; nothing was run`,
    suggestion: guess
      ? `did you mean \`${guess}\`? (parameters: ${list})`
      : `use only the parameters the tool lists: ${list}`,
    detail: { unknown, parameters: names },
  }
}
