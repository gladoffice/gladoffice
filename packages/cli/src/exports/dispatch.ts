// SPDX-License-Identifier: Apache-2.0
// Running a dedicated command for a headless export route (docs/spec/conversions.md, Export
// front door): the route is that command, with the route's output and format.
import type { ParsedArgs } from '../args'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'
import type { ExportCall, Produced } from './types'

/** `args` for `<verb> <input>` with these flags in place of the caller's --to and --out */
function commandArgs(
  args: ParsedArgs,
  positionals: string[],
  flags: Record<string, string | true>,
): ParsedArgs {
  const { to: _to, out: _out, ...rest } = args.flags
  return { positionals, flags: { ...rest, ...flags } }
}

/**
 * `<command> render <input> --out <output> --format <to>`: the command writes the file
 * (convert has already refused an existing output without --force).
 */
export async function renderAs(run: CommandDef['run'], call: ExportCall): Promise<Produced> {
  const result = await run(
    commandArgs(call.args, ['render', call.input], {
      out: call.output,
      format: call.to,
      force: true,
    }),
    call.ctx,
  )
  return { detail: result.detail ?? {} }
}

/** an option that belongs to the other area's routes is an error, not ignored */
export function refuseForeign(call: ExportCall, names: readonly string[], owner: string): void {
  const given = names.filter((name) => call.args.flags[name] !== undefined)
  if (given.length)
    throw new CliError(
      EXIT.usage,
      `${given.map((n) => `--${n}`).join(', ')} is for a ${owner} source, not .${call.from}`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: `leave out ${given.map((n) => `--${n}`).join(', ')}`,
      },
    )
}
