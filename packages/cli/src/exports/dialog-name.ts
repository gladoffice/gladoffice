// SPDX-License-Identifier: Apache-2.0
import { flagBool } from '../args'
import { resolveOutput } from '../fs'
import type { ExportCall } from './types'

/**
 * The output under the dialog's name for a target named by its id (`--to hyperframes` →
 * `<name>-hyperframes.zip`); an output the caller named keeps its name.
 */
export function dialogName(
  { to, output, args, ctx }: Pick<ExportCall, 'to' | 'output' | 'args' | 'ctx'>,
  ext: string,
): string {
  if (!output.endsWith(`.${to}`)) return output
  const written = output.slice(0, -to.length - 1) + `-${to}.${ext}`
  resolveOutput(written, ctx, { force: flagBool(args, 'force'), fresh: true })
  return written
}
