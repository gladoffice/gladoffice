// SPDX-License-Identifier: Apache-2.0
/**
 * An edit that refuses a file changed since an earlier command read it
 * (docs/spec/agent-connector.md, A file changed since it was read). One place for every
 * command that lists the option.
 */
import { flagString, type ParsedArgs } from './args'
import { resolveInputPath } from './fs'
import { expectingFile, readFingerprint } from './read-files'
import type { CommandContext, CommandDef, OptionDef } from './registry'
import type { CommandResult } from './result'

export const FINGERPRINT_OPTION: OptionDef = {
  name: 'fingerprint',
  value: 'id',
  description: "apply: read's detail.fingerprint; a file changed since is refused (stale)",
}

/** The command's own run; a read's answer names the version of the file it read. */
export async function runFingerprinted(
  def: CommandDef,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (!def.options?.includes(FINGERPRINT_OPTION)) return def.run(args, ctx)
  const [verb, file] = args.positionals
  const asked = flagString(args, 'fingerprint')
  if (asked !== undefined)
    return expectingFile(resolveInputPath(file, ctx), asked, () => def.run(args, ctx))
  const result = await def.run(args, ctx)
  const fingerprint = verb === 'read' ? readFingerprint(resolveInputPath(file, ctx)) : undefined
  // first, as a note on how to read on ends the printed answer
  return fingerprint ? { ...result, detail: { fingerprint, ...result.detail } } : result
}
