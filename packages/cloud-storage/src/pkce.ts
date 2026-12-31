// SPDX-License-Identifier: Apache-2.0
// PKCE (RFC 7636): a sign-in's code is of no use without the verifier, which stays here.
import { toBase64 } from '@gladoffice/platform/base64'

const base64url = (bytes: Uint8Array) =>
  toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const randomName = () => base64url(crypto.getRandomValues(new Uint8Array(32)))

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomName()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: base64url(new Uint8Array(digest)) }
}
