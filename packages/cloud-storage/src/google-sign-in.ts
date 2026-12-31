// SPDX-License-Identifier: Apache-2.0
// Google's tokens for an installed app (docs/spec/cloud-storage.md, 7).
import { CloudError } from './provider'

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file'

export interface GoogleTokens {
  token: string
  seconds: number
  /** lasts until the user takes the access back; a renewal brings none */
  refresh?: string
}

/** A code or a refresh token for an access token; `signed-out` when Google no longer takes it. */
export async function googleTokens(
  client: { client: string; secret: string; tokens: string },
  grant:
    | {
        grant_type: 'authorization_code'
        code: string
        code_verifier: string
        redirect_uri: string
      }
    | { grant_type: 'refresh_token'; refresh_token: string },
  send: typeof fetch = fetch,
): Promise<GoogleTokens> {
  const form = { client_id: client.client, client_secret: client.secret, ...grant }
  const unreachable = () => {
    throw new CloudError('offline')
  }
  const answer = await send(client.tokens, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(30_000),
  }).catch(unreachable)
  if (answer.status === 429 || answer.status >= 500) throw new CloudError('busy')
  const said = (await answer.json().catch(unreachable)) as {
    access_token?: string
    expires_in?: number
    refresh_token?: string
    scope?: string
    error?: string
  }
  if (said.error === 'invalid_grant') throw new CloudError('signed-out')
  if (!answer.ok || !said.access_token) throw new CloudError('failed')
  // Google's page lets the user untick the one thing asked for
  if (said.scope !== undefined && !said.scope.split(' ').includes(DRIVE_FILE_SCOPE))
    throw new CloudError('signed-out')
  return {
    token: said.access_token,
    seconds: said.expires_in ?? 0,
    ...(said.refresh_token ? { refresh: said.refresh_token } : {}),
  }
}
