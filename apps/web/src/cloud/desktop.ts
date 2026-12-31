// SPDX-License-Identifier: Apache-2.0
// Google Drive in the desktop app (docs/spec/cloud-storage.md, 7): the sign-in in the system's
// browser, the refresh token in the system's keychain, and the requests through the app.
import { PlatformCancelledError, platform } from '@gladoffice/platform'
import { CloudError, type CloudReason } from '@gladoffice/cloud-storage'
import { googleTokens, type GoogleTokens } from '@gladoffice/cloud-storage/google-sign-in'
import { toBase64 } from '@gladoffice/platform/base64'
import { electron } from '@gladoffice/platform/desktop-window'
import type { CloudWish } from './channel'
import { runDriveJob, type DriveCall } from './drive-job'
import { cloudHere } from './here'

const ENTRY = 'google-drive-sign-in'
/** the app's own answer (apps/desktop/electron/cloud-sign-in.ts, SignInAnswer) */
interface Came {
  code: string
  redirect: string
  ids: string[]
}

const send: typeof fetch = (input, init) => platform.network!.fetch(input, init)

/** also here, for a system whose keychain keeps nothing: then the sign-in lasts until the app ends */
let refresh: string | undefined
async function remember(next: string | undefined): Promise<void> {
  refresh = next
  await (next ? platform.keychain!.set(ENTRY, next) : platform.keychain!.delete(ENTRY)).catch(
    () => {},
  )
}

/** A new token without the user; undefined when they have to sign in. */
export async function renewedToken(): Promise<GoogleTokens | undefined> {
  refresh ??= await platform.keychain!.get(ENTRY).catch(() => undefined)
  if (!refresh) return undefined
  try {
    return await googleTokens(
      cloudHere!.desktop!,
      { grant_type: 'refresh_token', refresh_token: refresh },
      send,
    )
  } catch (error) {
    if ((error as CloudError).reason !== 'signed-out') throw error
    // the access was taken back on Google's page
    await remember(undefined)
    return undefined
  }
}

const base64url = (bytes: Uint8Array) =>
  toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Google in the system's browser: `again` opens the same page once more, `end` stops waiting. */
export async function browserTrip(wish: CloudWish, done: string) {
  const app = electron()!
  const google = cloudHere!.desktop!
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = base64url(new Uint8Array(digest))
  const ask = () =>
    app.invoke('cloud_sign_in', { client: google.client, challenge, wish, done }) as Promise<Came>
  const answer = ask().then(
    async ({ code, redirect, ids }) => {
      const tokens = await googleTokens(
        google,
        {
          grant_type: 'authorization_code',
          code,
          code_verifier: verifier,
          redirect_uri: redirect,
        },
        send,
      )
      if (tokens.refresh) await remember(tokens.refresh)
      return { ...tokens, ids }
    },
    (error: unknown) => {
      if (String(error).includes('cancelled')) throw new PlatformCancelledError('Google Drive')
      throw new CloudError(String(error).includes('offline') ? 'offline' : 'failed')
    },
  )
  return {
    answer,
    // the first call's answer is this one's too, and a code is good for one exchange
    again: () => void ask().catch(() => {}),
    end: () => void app.invoke('cloud_sign_in_cancel', { challenge }).catch(() => {}),
  }
}

/** One job in this page: the app sends its requests, so no worker with a policy of its own. */
export async function inApp(call: DriveCall, signal?: AbortSignal): Promise<{ value: unknown }> {
  const stoppable: typeof fetch = (input, init) =>
    send(input, {
      ...init,
      signal: AbortSignal.any([signal, init?.signal].filter((one) => !!one)),
    })
  const done = await runDriveJob(call, stoppable)
  signal?.throwIfAborted()
  if ('error' in done) throw new CloudError(done.error as CloudReason)
  return done
}
