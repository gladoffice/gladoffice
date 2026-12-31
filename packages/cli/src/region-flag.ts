// SPDX-License-Identifier: Apache-2.0
import { isRegion } from '@gladoffice/platform/region'
import { flagString, type ParsedArgs } from './args'
import { CliError, EXIT } from './result'

/** `--region XX`, in capitals */
export function regionFlag(args: ParsedArgs): string | undefined {
  const code = flagString(args, 'region')?.toUpperCase()
  if (code !== undefined && !isRegion(code))
    throw new CliError(EXIT.usage, `--region ${code}: not a two-letter region such as DE`)
  return code
}
