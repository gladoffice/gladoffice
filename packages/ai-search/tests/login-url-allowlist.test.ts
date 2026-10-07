// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import { afterEach, describe, expect, it, vi } from 'vitest'
// The real guard, not a mirror: isAllowedAuthUrl is exported so these pins
// fail if the predicate ever drifts (review point 2).
import { isAllowedAuthUrl, startGladOfficeLogin } from '../src/gladoffice-auth'

describe('isAllowedAuthUrl', () => {
  const BASE = 'about:blank#removed-cloud-service'

  it('accepts https on the endpoint host', () => {
    expect(isAllowedAuthUrl('about:blank#removed-cloud-service', BASE)).toBeTruthy()
  })

  it('accepts sibling hosts on the endpoint registrable domain (review point 1)', () => {
    // the verify page may move between the auth service's own hosts
    expect(isAllowedAuthUrl('about:blank#removed-cloud-service', BASE)).toBeTruthy()
    expect(isAllowedAuthUrl('about:blank#removed-cloud-service', BASE)).toBeTruthy()
  })

  it('accepts siblings of a non-www staging base', () => {
    expect(
      isAllowedAuthUrl(
        'about:blank#removed-cloud-service',
        'about:blank#removed-cloud-service',
      ),
    ).toBeTruthy()
  })

  it('still refuses a different registrable domain', () => {
    // a staging endpoint must not be able to send the browser to production,
    // and no host outside the endpoint's registrable domain passes
    expect(
      isAllowedAuthUrl('about:blank#removed-cloud-service', 'about:blank#removed-cloud-service'),
    ).toBeFalsy()
    expect(isAllowedAuthUrl('about:blank#removed-cloud-service', BASE)).toBeFalsy()
    expect(isAllowedAuthUrl('about:blank#removed-cloud-service', BASE)).toBeFalsy()
  })

  it('refuses other protocols and unparseable input', () => {
    for (const bad of [
      'file:///etc/passwd',
      'smb://share/x',
      'ms-msdt:-foo',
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
    process.env.GSK_BASE_URL = 'about:blank#removed-cloud-service'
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

  it('opens a sibling-host auth_url (auth.legacyCloud.ai) end-to-end', async () => {
    stubDeviceCode('about:blank#removed-cloud-service')
    const events: { phase: string; url?: string }[] = []
    startGladOfficeLogin((p) => events.push(p))
    await vi.waitFor(() => expect(events.at(-1)?.phase).toBe('error')) // poll stub answers 'expired'
    expect(events[0]).toEqual({
      phase: 'url',
      url: 'about:blank#removed-cloud-service',
      expiresInSec: 1,
    })
  })
})
