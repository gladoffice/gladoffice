// SPDX-License-Identifier: Apache-2.0
// The refusals the targets of `publish` share (docs/spec/publish-site.md, 5).
import type { PublishError } from '@gladoffice/cloud-storage/site'
import { CliError, EXIT, type ErrorHints } from '../result'

export const usage = (message: string, hints: ErrorHints = {}) =>
  new CliError(EXIT.usage, message, undefined, { reason: 'invalid_argument', ...hints })

export const exists = (message: string, suggestion: string) =>
  new CliError(EXIT.file, message, undefined, { reason: 'output_exists', suggestion })

export const failed = (message: string, suggestion?: string) =>
  new CliError(EXIT.conversion, message, undefined, {
    reason: 'conversion_failed',
    ...(suggestion ? { suggestion } : {}),
  })

export function sharedRefusal(
  { reason, detail }: PublishError,
  host: { name: string; token: string; largest: string; tooMany: string },
): CliError {
  const over = (message: string) =>
    new CliError(EXIT.file, message, undefined, { reason: 'resource_limit' })
  switch (reason) {
    case 'token':
      return usage(`${host.name} did not accept the token in ${host.token}`)
    case 'too-large':
      return over(`${detail} is over the ${host.largest} ${host.name} takes`)
    case 'too-many':
      return over(host.tooMany)
    case 'busy':
      return failed(`${host.name} is busy or asks for a pause`, 'try again later')
    case 'offline':
      return failed(`${host.name} could not be reached`, 'check the connection and try again')
    default:
      return failed(`publishing failed: ${detail ?? reason}`)
  }
}
