// SPDX-License-Identifier: Apache-2.0
// The texts of signing in to publish, for the Publish dialog and the content manager
// (docs/spec/publish-sign-in.md, 2). A language has a file once its translation is delivered; until
// then it shows English.
import type { Params } from '@gladoffice/i18n'
import type { PublishFailure } from '@gladoffice/platform/publish-site'
import type { SignInService } from '@gladoffice/platform/sign-in'
import { reactiveStrings } from './reactive-strings.svelte'
import { en } from '../sign-in-strings/locales/en'

export type SignInText = keyof typeof en

const strings = reactiveStrings(
  en,
  import.meta.glob<{ default: Record<SignInText, string> }>([
    '../sign-in-strings/locales/*.ts',
    '!../sign-in-strings/locales/en.ts',
  ]),
)

export const signInText = (lang: string, key: SignInText, params?: Params): string =>
  strings.text(lang, key, params)

/** the services' names, the same in every language */
export const SERVICES: Record<SignInService, string> = {
  github: 'GitHub',
  cloudflare: 'Cloudflare',
}

const FAILURES: Partial<Record<PublishFailure['failed'], SignInText>> = {
  denied: 'failedDenied',
  expired: 'failedExpired',
  port: 'failedPort',
  offline: 'failedOffline',
  busy: 'failedBusy',
  'signed-out': 'signedOut',
}

/** why a sign-in failed; none: the person ended it */
export function signInFailure(
  lang: string,
  service: SignInService,
  { failed, detail }: PublishFailure,
): string | undefined {
  if (failed === 'cancelled') return undefined
  const params = { service: SERVICES[service], error: detail ?? failed }
  return signInText(lang, FAILURES[failed] ?? 'failed', params)
}
