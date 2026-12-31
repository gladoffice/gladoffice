// SPDX-License-Identifier: Apache-2.0
// The CLI's own sign-ins with GitHub and Cloudflare (docs/spec/publish-sign-in.md, 5): a file only the user
// can read, as the CLI has no keychain. The desktop app has others, so neither ends the other's.
import { chmod, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { signInKeeper, type SignInKeeper } from '@gladoffice/cloud-storage/sign-in'
import { SIGN_IN_CLIENTS } from '@gladoffice/cloud-storage/sign-in-clients'
import type { SignInService } from '@gladoffice/platform/sign-in'
import { gladofficeConfigDir } from './config-dir'

/** the variables that win over a sign-in */
export const TOKEN_VARIABLES = {
  github: 'GITHUB_TOKEN',
  cloudflare: 'CLOUDFLARE_API_TOKEN',
} as const

export const SERVICE_NAMES = { github: 'GitHub', cloudflare: 'Cloudflare' } as const

/** a command that was killed leaves its lock behind; a renewal takes at most half of this */
const STALE_MS = 60_000

export const signInFile = (env: NodeJS.ProcessEnv): string =>
  join(gladofficeConfigDir(env), 'sign-in.json')

const isCode = (error: unknown, ...codes: string[]) =>
  codes.includes((error as NodeJS.ErrnoException).code ?? '')

/** a test replaces `fetch` later than this module is read */
export const send: typeof fetch = (...asked) => globalThis.fetch(...asked)

export function signIns(env: NodeJS.ProcessEnv): SignInKeeper {
  const folder = gladofficeConfigDir(env)
  const file = signInFile(env)

  async function all(): Promise<Record<string, string>> {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as Record<string, string>
    } catch (error) {
      // a damaged file is no sign-in: the next one writes it anew
      if (isCode(error, 'ENOENT') || error instanceof SyntaxError) return {}
      throw error
    }
  }

  async function change(service: SignInService, text: string | undefined): Promise<void> {
    const { [service]: _, ...rest } = await all()
    const partly = `${file}.${process.pid}`
    await writeFile(partly, JSON.stringify({ ...rest, ...(text ? { [service]: text } : {}) }), {
      mode: 0o600,
    })
    // an older file of that name keeps its mode
    await chmod(partly, 0o600)
    await rename(partly, file)
  }

  /** a refresh token works once: one process at a time renews */
  async function alone<T>(work: () => Promise<T>): Promise<T> {
    const lock = join(folder, 'sign-in.lock')
    await mkdir(folder, { recursive: true, mode: 0o700 })
    for (;;)
      try {
        await (await open(lock, 'wx', 0o600)).close()
        break
      } catch (error) {
        // Windows refuses a file that is just being removed
        if (!isCode(error, 'EEXIST', 'EPERM')) throw error
        const since = await stat(lock).then(
          ({ mtimeMs }) => Date.now() - mtimeMs,
          () => 0,
        )
        if (since > STALE_MS) await rm(lock, { force: true })
        else await new Promise((resolve) => setTimeout(resolve, 50))
      }
    try {
      return await work()
    } finally {
      await rm(lock, { force: true })
    }
  }

  return signInKeeper({
    clients: SIGN_IN_CLIENTS,
    fetch: send,
    alone,
    store: {
      read: async (service) => (await all())[service],
      write: change,
      remove: (service) => change(service, undefined),
    },
  })
}

/** a service's token for a command, and how a refusal names it */
export interface Access {
  service: SignInService
  token: string
  fetch: typeof fetch
  /** "the token in GITHUB_TOKEN" */
  holder: string
  signedIn: boolean
  /** an error as it is said: a sign-in that was ended at the service is removed */
  ended(error: unknown): Promise<unknown>
}

/** the variable's token, else the sign-in's; none: neither is there */
export async function accessTo(
  service: SignInService,
  env: NodeJS.ProcessEnv,
): Promise<Access | undefined> {
  const variable = TOKEN_VARIABLES[service]
  const given = env[variable]?.trim()
  if (given)
    return {
      service,
      token: given,
      fetch: send,
      holder: `the token in ${variable}`,
      signedIn: false,
      ended: async (error) => error,
    }
  const keeper = signIns(env)
  const token = await keeper.token(service)
  if (!token) return undefined
  return {
    service,
    token,
    fetch: keeper.lasting(service, send),
    holder: 'your sign-in',
    signedIn: true,
    ended: (error) => keeper.ended(service, error),
  }
}
