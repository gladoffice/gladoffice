// SPDX-License-Identifier: Apache-2.0
import { flagBool, flagString, type ParsedArgs } from './args'
import { extension, resolveOutput, type PathContext } from './fs'
import { FAMILY } from './limits'
import { CliError, EXIT } from './result'
import type { OfficeFamily } from './sniff'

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

/**
 * The `--out` of a command that writes Office files keeps their kind: a Word document is
 * never written as `x.pdf`, which no program opens. An empty one is resolveOutput's to refuse.
 */
export function assertOfficeOut(args: ParsedArgs, kind: OfficeFamily, folder?: string): void {
  const out = flagString(args, 'out')
  if (!out) return
  const ext = extension(out)
  if (FAMILY[ext] === kind || (folder && ext === folder)) return
  throw new CliError(
    EXIT.usage,
    `--out must end in .${kind}${folder ? ` or .${folder}` : ''}`,
    undefined,
    {
      reason: 'invalid_argument',
      suggestion: `write a .${kind}, then make another format of it with \`gladoffice convert <file> --to <format>\``,
    },
  )
}
