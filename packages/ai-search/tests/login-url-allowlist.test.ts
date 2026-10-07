// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import { afterEach, describe, expect, it, vi } from 'vitest'
// The real guard, not a mirror: isAllowedAuthUrl is exported so these pins
// fail if the predicate ever drifts (review point 2).
import { isAllowedAuthUrl, startGladOfficeLogin } from '../src/gladoffice-auth'

// Reserved hosts exercise the real URL guard without configuring a production service.
const BASE = 'https://www.example.test'
const AUTH_URL = 'https://auth.example.test/device'

describe('isAllowedAuthUrl', () => {
  it('accepts https on the endpoint host', () => {
    expect(isAllowedAuthUrl('https://www.example.test/device', BASE)).toBeTruthy()
  })

  it('accepts sibling hosts on the endpoint registrable domain (review point 1)', () => {
    // the verify page may move between the auth service's own hosts
    expect(isAllowedAuthUrl(AUTH_URL, BASE)).toBeTruthy()
    expect(isAllowedAuthUrl('https://example.test/device', BASE)).toBeTruthy()
  })

  it('accepts siblings of a non-www staging base', () => {
    expect(
      isAllowedAuthUrl('https://auth.staging.example.test/device', 'https://staging.example.test'),
    ).toBeTruthy()
  })

  it('still refuses a different registrable domain', () => {
    // A staging endpoint cannot redirect to the production tree, and a suffix
    // lookalike or a separate domain must never pass the host boundary.
    expect(isAllowedAuthUrl(AUTH_URL, 'https://staging.example.test')).toBeFalsy()
    expect(isAllowedAuthUrl('https://example.test.attacker.test/device', BASE)).toBeFalsy()
    expect(isAllowedAuthUrl('https://not-example.test/device', BASE)).toBeFalsy()
  })

  it('refuses other protocols and unparseable input', () => {
    for (const bad of [
      'file:///etc/passwd',
      'smb://share/x',
      'ms-msdt:-foo',
      'http://www.example.test/device',
      'about:blank#removed-cloud-service',
      'javascript:alert(1)',
      'not a url',
    ]) {
      expect(isAllowedAuthUrl(bad, BASE)).toBeFalsy()
    }
  })

  it('requires exact host equality for IP literals and localhost', () => {
    expect(isAllowedAuthUrl('https://localhost/device', 'https://localhost')).toBeTruthy()
    expect(isAllowedAuthUrl('https://sub.localhost/device', 'https://localhost')).toBeFalsy()
    expect(isAllowedAuthUrl('https://127.0.0.1/device', 'https://127.0.0.1')).toBeTruthy()
    // `evil.127.0.0.1` is a public DNS name that resolves elsewhere
    expect(isAllowedAuthUrl('https://evil.127.0.0.1/device', 'https://127.0.0.1')).toBeFalsy()
    expect(isAllowedAuthUrl('https://[::1]/device', 'https://[::1]')).toBeTruthy()
    expect(isAllowedAuthUrl('https://[::2]/device', 'https://[::1]')).toBeFalsy()
  })
})

// Real-module pass: run the real login flow against a stubbed endpoint; the
// allowlist decision must surface in the emitted events.
describe('startGladOfficeLogin auth_url allowlist', () => {
  let savedBase: string | undefined
  let savedFetch: typeof fetch | undefined

  const stubDeviceCode = (authUrl: string, pollJson: unknown = { status: 'expired' }) => {
    savedBase = process.env.GSK_BASE_URL
    savedFetch = globalThis.fetch
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input)
      if (url.includes('/office_addin_auth/device_code')) {
        return new Response(
          JSON.stringify({
            device_code: 'dc',
            auth_url: authUrl,
            expires_in: 1,
            poll_interval: 0.001,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify(pollJson), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch
    process.env.GSK_BASE_URL = BASE
  }

  afterEach(() => {
    if (savedBase === undefined) delete process.env.GSK_BASE_URL
    else process.env.GSK_BASE_URL = savedBase
    if (savedFetch !== undefined) globalThis.fetch = savedFetch
    vi.unstubAllGlobals()
  })

  it('emits error "auth_url_rejected" and never a url event for a file:// auth_url', async () => {
    stubDeviceCode('file:///etc/passwd')
    const events: { phase: string; error?: string }[] = []
    startGladOfficeLogin((p) => events.push(p))
    await vi.waitFor(() => expect(events.at(-1)?.phase).toBe('error'))
    expect(events).toEqual([{ phase: 'error', error: 'auth_url_rejected' }])
  })

  it('opens a sibling-host auth_url against the mocked endpoint end-to-end', async () => {
    stubDeviceCode(AUTH_URL)
    const events: { phase: string; url?: string }[] = []
    startGladOfficeLogin((p) => events.push(p))
    await vi.waitFor(() => expect(events.at(-1)?.phase).toBe('error')) // poll stub answers 'expired'
    expect(events[0]).toEqual({
      phase: 'url',
      url: AUTH_URL,
      expiresInSec: 1,
    })
  })
})
