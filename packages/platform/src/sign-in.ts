// SPDX-License-Identifier: Apache-2.0
// Signing in to publish from the desktop app (docs/spec/publish-sign-in.md): what the page and the main
// process (apps/desktop/electron/sign-in.ts) say to each other. The page never gets a token.
import { electron } from './desktop-window'
import type { PublishFailure, PublishStatus } from './publish-site'

export type SignInService = 'github' | 'cloudflare'

/** what the person does in the browser */
export interface SignInStep {
  /** the service's page */
  address: string
  /** the code to type in there (GitHub) */
  code?: string
}

/** a repository (its name twice) or an account the sign-in reaches */
export interface SignInChoice {
  id: string
  name: string
}

/** where a person lets the app use a repository */
export const GITHUB_INSTALL_PAGE = 'https://github.com/apps/gladoffice/installations/new'

/**
 * Whether the field for a token is shown, where one is asked for: what was typed counts only then.
 * `byToken`: the person wants to paste one though they could sign in.
 */
export const tokenShown = (status: PublishStatus | undefined, byToken: boolean): boolean =>
  !!status && (!status.signIn || byToken)

/** GitHub's page for a new private repository, its name filled in */
export const newRepositoryPage = (name: string): string =>
  `https://github.com/new?${new URLSearchParams({ name, visibility: 'private' })}`

/** GitHub's page for a fine-grained token, filled in; the repository is still to be chosen there */
export const githubTokenPage = (
  repository = '',
  permissions: Record<string, 'read' | 'write'> = { contents: 'write' },
): string =>
  `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: 'GladOffice',
    description: 'Publishes a website from GladOffice',
    // without an owner GitHub takes the person's own account
    ...(repository.includes('/') ? { target_name: repository.split('/')[0]! } : {}),
    ...permissions,
  })}`

const ask = <T>(command: string, args?: object) => electron()!.invoke(command, args) as Promise<T>

/** `done` is what the browser says at the end */
export const startSignIn = (service: SignInService, done: string) =>
  ask<SignInStep | PublishFailure>('sign_in_start', { service, done })

/** the end of the sign-in that was started */
export const signInEnd = () => ask<{ as: string } | PublishFailure>('sign_in_end')

export const cancelSignIn = () => ask<void>('sign_in_cancel')

export const signInChoices = (service: SignInService) =>
  ask<SignInChoice[] | PublishFailure>('sign_in_choices', { service })
