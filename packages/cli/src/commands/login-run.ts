// SPDX-License-Identifier: Apache-2.0
// `login` and `logout` (docs/spec/publish-sign-in.md, 5), by the core the desktop app uses.
import { cloudflareSignIn } from '@gladoffice/cloud-storage/cloudflare-sign-in'
import { githubCode, githubGrant } from '@gladoffice/cloud-storage/sign-in'
import { SIGN_IN_CLIENTS } from '@gladoffice/cloud-storage/sign-in-clients'
import { PublishError } from '@gladoffice/cloud-storage/site'
import { GITHUB_INSTALL_PAGE, type SignInService } from '@gladoffice/platform/sign-in'
import type { ParsedArgs } from '../args'
import type { CommandContext, CommandDef } from '../registry'
import type { CliError } from '../result'
import { send, SERVICE_NAMES, signInFile, signIns, TOKEN_VARIABLES } from '../sign-ins'
import { failed, sharedRefusal, usage } from './publish-refusal'

const SERVICES = ['github', 'cloudflare'] as const

function serviceIn(args: ParsedArgs): SignInService | undefined {
  const [name] = args.positionals
  const service = SERVICES.find((each) => each === name)
  if (name !== undefined && !service)
    throw usage(`there is no sign-in with ${name}`, { suggestion: 'use github or cloudflare' })
  return service
}

function refusal(error: unknown, service: SignInService): unknown {
  if (!(error instanceof PublishError)) return error
  const name = SERVICE_NAMES[service]
  const said: Partial<Record<PublishError['reason'], () => CliError>> = {
    denied: () => failed('the sign-in was declined'),
    expired: () =>
      failed('the time for the sign-in ran out', `run gladoffice login ${service} again`),
    port: () =>
      failed(
        'other programs use the ports 17816, 17817 and 17818 of this computer',
        `close one, or set ${TOKEN_VARIABLES[service]}`,
      ),
    refused: () => failed(`the sign-in failed: ${error.detail}`),
  }
  return (
    said[error.reason]?.() ??
    sharedRefusal(error, { name, holder: 'your sign-in', service, largest: '', tooMany: '' })
  )
}

async function signIn(service: SignInService, { log }: CommandContext) {
  const asking = { client: SIGN_IN_CLIENTS[service], fetch: send }
  if (service === 'github') {
    const device = await githubCode(asking)
    log(`Open ${device.address} and enter the code ${device.code}`)
    return githubGrant(device, asking)
  }
  const said = 'Go back to the terminal. You can close this page.'
  const { address, tokens } = await cloudflareSignIn(asking, said)
  log(`Open ${address}`)
  return tokens
}

export const login: CommandDef['run'] = async (args, ctx) => {
  const service = serviceIn(args)
  const keeper = signIns(ctx.env)
  if (!service) {
    const lines: string[] = []
    const detail: Record<string, { source: 'environment' | 'sign-in' | null; name?: string }> = {}
    for (const each of SERVICES) {
      const variable = TOKEN_VARIABLES[each]
      const { as } = await keeper.status(each)
      const source = ctx.env[variable]?.trim() ? 'environment' : as === undefined ? null : 'sign-in'
      detail[each] = { source, ...(source === 'sign-in' && as ? { name: as } : {}) }
      const said = {
        environment: `the token in ${variable}`,
        'sign-in': as ? `signed in as ${as}` : 'signed in',
        none: 'not signed in',
      }[source ?? 'none']
      lines.push(`${SERVICE_NAMES[each]}: ${said}`)
    }
    return { summary: lines.join('\n'), detail, summaryOnly: true }
  }
  if (!SIGN_IN_CLIENTS[service])
    throw failed(
      `this build has no sign-in with ${SERVICE_NAMES[service]}`,
      `set ${TOKEN_VARIABLES[service]}`,
    )
  try {
    const name = await keeper.keep(service, await signIn(service, ctx))
    const more = [
      service === 'github' && `choose the repositories GladOffice may use: ${GITHUB_INSTALL_PAGE}`,
      ctx.env[TOKEN_VARIABLES[service]]?.trim() &&
        `the token in ${TOKEN_VARIABLES[service]} is still used in its place`,
    ].filter((line) => typeof line === 'string' && line)
    const file = signInFile(ctx.env)
    return {
      summary: [
        `signed in with ${SERVICE_NAMES[service]}${name ? ` as ${name}` : ''}`,
        `kept in ${file}`,
        ...more,
      ].join('\n'),
      detail: { service, ...(name ? { name } : {}), file },
      summaryOnly: true,
    }
  } catch (error) {
    throw refusal(error, service)
  }
}

export const logout: CommandDef['run'] = async (args, ctx) => {
  const service = serviceIn(args)
  if (!service)
    throw usage('say which sign-in to remove', {
      reason: 'missing_argument',
      suggestion: 'pass github or cloudflare',
    })
  const keeper = signIns(ctx.env)
  const { token } = await keeper.status(service)
  if (token) await keeper.forget(service)
  const name = SERVICE_NAMES[service]
  return {
    summary: token ? `signed out of ${name}` : `you were not signed in with ${name}`,
    detail: { service, removed: token },
    summaryOnly: true,
  }
}
