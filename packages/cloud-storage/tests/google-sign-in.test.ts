// SPDX-License-Identifier: Apache-2.0
// Google's tokens for the desktop app (docs/spec/cloud-storage.md, 7), against a server of our own.
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DRIVE_FILE_SCOPE, googleTokens } from '../src/google-sign-in'
import { fakeDrive, type FakeDrive } from './fake-drive'

let google: FakeDrive
beforeEach(async () => void (google = await fakeDrive()))
afterEach(() => google.close())

const client = () => ({ client: 'desk', secret: 'public', tokens: `${google.url}/token` })
const exchange = (code: string, verifier: string) =>
  googleTokens(client(), {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: 'http://127.0.0.1:5/',
  })
const renew = (refresh: string) =>
  googleTokens(client(), { grant_type: 'refresh_token', refresh_token: refresh })
const issue = (code: string, verifier: string) =>
  google.codes.set(code, createHash('sha256').update(verifier).digest('base64url'))

it('a code becomes tokens once, with its verifier, and the refresh token renews', async () => {
  issue('c1', 'verifier')
  const first = await exchange('c1', 'verifier')
  expect(first).toEqual({ token: 'renewed-1', seconds: 3599, refresh: 'refresh-c1' })
  expect(await renew('refresh-c1')).toEqual({ token: 'renewed-2', seconds: 3599 })
  await expect(exchange('c1', 'verifier')).rejects.toMatchObject({ reason: 'signed-out' })
  issue('c2', 'verifier')
  await expect(exchange('c2', 'another')).rejects.toMatchObject({ reason: 'signed-out' })
  // nothing of it is in an address
  expect(new Set(google.log)).toEqual(new Set(['POST /token']))
})

it('an access taken back, no connection and a busy Google are told apart', async () => {
  await expect(renew('refresh-gone')).rejects.toMatchObject({ reason: 'signed-out' })
  google.fail(/token/, 'cut')
  await expect(renew('refresh-gone')).rejects.toMatchObject({ reason: 'offline' })
  google.fail(/token/, { status: 503 })
  await expect(renew('refresh-gone')).rejects.toMatchObject({ reason: 'busy' })
})

it('a sign-in without the Drive permission is none', async () => {
  const played = (scope: string) => async () =>
    Response.json({ access_token: 't', expires_in: 1, scope })
  const ask = (scope: string) =>
    googleTokens(client(), { grant_type: 'refresh_token', refresh_token: 'r' }, played(scope))
  await expect(ask('openid')).rejects.toMatchObject({ reason: 'signed-out' })
  expect(await ask(`openid ${DRIVE_FILE_SCOPE}`)).toEqual({ token: 't', seconds: 1 })
})
