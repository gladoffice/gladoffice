// SPDX-License-Identifier: Apache-2.0
// GladOffice's registrations at GitHub and Cloudflare (docs/spec/publish-sign-in.md, 1). A client id
// is public, and there is no secret. An empty one turns that service's sign-in off.
import type { SignInService } from '@gladoffice/platform/sign-in'

export type SignInClients = Readonly<Record<SignInService, string>>

export const SIGN_IN_CLIENTS: SignInClients = {
  github: 'Iv23livBf12bx87On4SC',
  cloudflare: '05713844ca792fca774d096c2e8457bc',
}

/**
 * All the Cloudflare client is registered for, and so all it may ask: "Workers, Admin", as Edit makes no
 * new Worker, and "Account Settings, Read". The ids are from Cloudflare's list, which only who is signed
 * in there sees.
 */
export const CLOUDFLARE_SCOPES: readonly string[] = [
  'workers-scripts.admin',
  'account-settings.read',
]

/** where Cloudflare's answer comes back to, as registered there; another program may have a port */
export const CLOUDFLARE_HOST = '127.0.0.1'
export const CLOUDFLARE_PORTS: readonly number[] = [17816, 17817, 17818]
export const CLOUDFLARE_PATH = '/oauth/callback'
