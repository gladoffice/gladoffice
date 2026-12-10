// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { mayLeave, ownOrigins } from './policy'

const CSP =
  "default-src 'self'; img-src 'self' data: https://img0.gladoffice.com; font-src https://font0.gladoffice.com; connect-src 'self' blob: https://tmpl0.gladoffice.com https://gladoffice.com; frame-src 'self' blob: https: gladoffice-content:"

describe('outgoing requests', () => {
  const own = ownOrigins(CSP)

  it('our own sites are the https origins the CSP names, never a bare scheme', () => {
    expect([...own].sort()).toEqual([
      'https://font0.gladoffice.com',
      'https://gladoffice.com',
      'https://img0.gladoffice.com',
      'https://tmpl0.gladoffice.com',
    ])
  })

  it('the browser itself and the app page reach only our own sites', () => {
    const spellcheck = 'https://redirector.gvt1.com/edgedl/chrome/dict/en-us-10-2.bdic'
    expect(mayLeave(own, { url: spellcheck, resourceType: 'other' })).toBe(false)
    expect(
      mayLeave(own, {
        url: 'https://www.google.com/',
        resourceType: 'xhr',
        frameOrigin: 'app://gladoffice',
      }),
    ).toBe(false)
    expect(
      mayLeave(own, {
        url: 'https://img0.gladoffice.com/a.webp',
        resourceType: 'image',
        frameOrigin: 'app://gladoffice',
      }),
    ).toBe(true)
    expect(mayLeave(own, { url: 'wss://evil.example/', resourceType: 'webSocket' })).toBe(false)
  })

  it('the app schemes and local data never leave the machine', () => {
    for (const url of [
      'app://gladoffice/',
      'gladoffice-content://localhost/show.html',
      'blob:app://gladoffice/x',
      'data:,x',
    ])
      expect(mayLeave(own, { url, resourceType: 'other' }), url).toBe(true)
  })

  it('an embed the user previewed loads from its own site: its frame and what that frame asks for', () => {
    expect(
      mayLeave(own, {
        url: 'https://www.youtube.com/embed/x',
        resourceType: 'subFrame',
        frameOrigin: 'app://gladoffice',
      }),
    ).toBe(true)
    expect(
      mayLeave(own, {
        url: 'https://cdn.example/a.js',
        resourceType: 'script',
        frameOrigin: 'null',
      }),
    ).toBe(true)
    expect(
      mayLeave(own, {
        url: 'https://cdn.example/a.js',
        resourceType: 'script',
        frameOrigin: 'https://www.youtube.com',
      }),
    ).toBe(true)
  })
})
