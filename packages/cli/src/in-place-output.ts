// SPDX-License-Identifier: Apache-2.0
import { flagBool, flagString, type ParsedArgs } from './args'
import { resolveOutput, type PathContext } from './fs'

/**
 * The --out path, or `input` without one: in-place edits overwrite by design; --out onto
 * another existing file needs --force.
 */
export function inPlaceOutput(args: ParsedArgs, ctx: PathContext, input: string): string {
  const out = flagString(args, 'out')
  return resolveOutput(out, ctx, {
    fallback: input,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
}
