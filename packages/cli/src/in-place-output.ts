// SPDX-License-Identifier: Apache-2.0
import { flagBool, flagString, type ParsedArgs } from './args'
import { extension, resolveOutput, type PathContext } from './fs'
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
 * The `--out` of a command that edits the Office file `input` keeps its kind, as the edit keeps
 * the package's type: a Word document named `x.pdf`, or a document named as a template or as a
 * macro file, opens nowhere. `text` is the kind's form for git, for a plain file or one in that
 * form. An empty `--out` is resolveOutput's to refuse.
 */
export function assertOfficeOut(
  args: ParsedArgs,
  kind: OfficeFamily,
  input: string,
  text?: string,
): void {
  const out = flagString(args, 'out')
  if (!out) return
  const own = extension(input)
  const allowed = own === kind || own === text ? [kind, ...(text ? [text] : [])] : [own]
  if (allowed.includes(extension(out))) return
  throw new CliError(
    EXIT.usage,
    `--out must end in ${allowed.map((ext) => `.${ext}`).join(' or ')}`,
    undefined,
    {
      reason: 'invalid_argument',
      suggestion:
        'every other format is made with `gladoffice convert <file> --to <format>`, before or after the edit',
    },
  )
}
