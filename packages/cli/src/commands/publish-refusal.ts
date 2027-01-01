// SPDX-License-Identifier: Apache-2.0
// The refusals the targets of `publish` share (docs/spec/publish-site.md, 5), and `content`.
import { PublishError } from '@gladoffice/cloud-storage/site'
import { GITHUB_INSTALL_PAGE, type SignInService } from '@gladoffice/platform/sign-in'
import { CliError, EXIT, type ErrorHints } from '../result'
import { accessTo, SERVICE_NAMES, TOKEN_VARIABLES, type Access } from '../sign-ins'

export const usage = (message: string, hints: ErrorHints = {}) =>
  new CliError(EXIT.usage, message, undefined, { reason: 'invalid_argument', ...hints })

export const exists = (message: string, suggestion: string) =>
  new CliError(EXIT.file, message, undefined, { reason: 'output_exists', suggestion })

export const failed = (message: string, suggestion?: string) =>
  new CliError(EXIT.conversion, message, undefined, {
    reason: 'conversion_failed',
    ...(suggestion ? { suggestion } : {}),
  })

/** `create`: how to make a token, for who does not sign in */
export async function accessOrRefusal(
  service: SignInService,
  env: NodeJS.ProcessEnv,
  create: string,
): Promise<Access> {
  const name = SERVICE_NAMES[service]
  const access = await accessTo(service, env).catch((error: unknown) => {
    if (!(error instanceof PublishError)) throw error
    throw sharedRefusal(error, { name, holder: 'your sign-in', service, largest: '', tooMany: '' })
  })
  if (access) return access
  const variable = TOKEN_VARIABLES[service]
  throw usage(`you are not signed in with ${name}, and ${variable} is not set`, {
    reason: 'missing_argument',
    suggestion: `run gladoffice login ${service}, or ${create} and set the variable; it is never an argument`,
  })
}

export const githubAccess = (env: NodeJS.ProcessEnv): Promise<Access> =>
  accessOrRefusal(
    'github',
    env,
    'create a fine-grained token for this repository with Contents, Read and write, at https://github.com/settings/personal-access-tokens/new',
  )

/** `permission`: what the token needs, as GitHub names it */
export function githubRefusal(
  error: PublishError,
  asked: {
    repository: string
    branch?: string | undefined
    permission: string
    access: Access
  },
): CliError {
  const { repository, branch, access } = asked
  const { holder, signedIn } = access
  const allow = `let GladOffice use ${repository}: ${GITHUB_INSTALL_PAGE}`
  switch (error.reason) {
    case 'permission':
      return usage(`${holder} lacks a permission`, {
        suggestion: signedIn ? allow : `give it ${asked.permission} for ${repository}`,
      })
    case 'repository':
      return usage(`GitHub does not show ${repository} to ${holder}`, {
        suggestion: signedIn
          ? `check the name, and ${allow}`
          : 'check the name, and that the token is for this repository',
      })
    case 'branch':
      return usage(`${repository} has no branch ${branch}`, {
        suggestion: 'leave --branch out for the default branch',
      })
    case 'protected':
      return failed('the branch is protected', 'choose another --branch')
    default:
      return sharedRefusal(error, {
        name: 'GitHub',
        ...access,
        largest: '100 MB',
        tooMany: `${repository} has too many files`,
      })
  }
}

export function sharedRefusal(
  { reason, detail }: PublishError,
  host: {
    name: string
    service: SignInService
    holder: string
    largest: string
    tooMany: string
  },
): CliError {
  const over = (message: string) =>
    new CliError(EXIT.file, message, undefined, { reason: 'resource_limit' })
  switch (reason) {
    case 'token':
      return usage(`${host.name} did not accept ${host.holder}`)
    case 'signed-out':
      return usage(`your sign-in with ${host.name} has ended`, {
        suggestion: `run gladoffice login ${host.service}`,
      })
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
