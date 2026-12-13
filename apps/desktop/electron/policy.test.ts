// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  EmbedPreview,
  ExternalLinks,
  isAppDownload,
  mayLeave,
  ownOrigins,
  permissionAllowed,
  updaterMayReach,
} from './policy'

it("only the app's own downloads are saved", () => {
  expect(isAppDownload('blob:app://gladoffice/0b5e')).toBe(true)
  for (const url of [
    'https://example.com/a.exe',
    'blob:https://example.com/0b5e',
    'blob:null/0b5e',
    'data:application/octet-stream,x',
  ])
    expect(isAppDownload(url), url).toBe(false)
})

describe('links that leave the app', () => {
  it('a link opens in the browser after the user clicked or pressed a key, once per gesture', () => {
    const gate = new ExternalLinks()
    gate.input(1_000)
    expect(gate.mayOpen('https://example.com/', 1_200)).toBe(true)
    expect(gate.mayOpen('https://example.com/again', 1_300)).toBe(false)
    gate.input(2_000)
    expect(gate.mayOpen('http://example.com/', 2_100)).toBe(true)
  })

  it('no gesture, a stale one, or a scheme other than http(s): nothing opens', () => {
    const gate = new ExternalLinks()
    expect(gate.mayOpen('https://example.com/', 500)).toBe(false)
    gate.input(1_000)
    expect(gate.mayOpen('https://example.com/', 2_500)).toBe(false)
    gate.input(3_000)
    for (const url of ['file:///etc/passwd', 'mailto:a@b.c', 'javascript:alert(1)', 'app://x/'])
      expect(gate.mayOpen(url, 3_100), url).toBe(false)
  })
})

describe('permissions', () => {
  it('the app page asks on every route: its origin or any URL of it, hash routes included', () => {
    for (const at of [
      'app://gladoffice',
      'app://gladoffice/',
      'app://gladoffice/#/image',
      'app://gladoffice/?release=x#/music',
    ])
      expect(permissionAllowed('local-fonts', at), at).toBe(true)
  })

  it('another origin, or a permission not on the list, is refused', () => {
    expect(permissionAllowed('local-fonts', 'gladoffice-content://localhost/show.html')).toBe(false)
    expect(permissionAllowed('local-fonts', 'app://other/')).toBe(false)
    expect(permissionAllowed('geolocation', 'app://gladoffice/')).toBe(false)
  })

  it('media is the microphone only: no camera, and no request without its types', () => {
    const at = 'app://gladoffice/#/music'
    expect(permissionAllowed('media', at, ['audio'])).toBe(true)
    expect(permissionAllowed('media', at, ['video'])).toBe(false)
    expect(permissionAllowed('media', at, ['audio', 'video'])).toBe(false)
    expect(permissionAllowed('media', at, [])).toBe(false)
  })
})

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

  const player = {
    url: 'https://www.youtube.com/embed/x',
    resourceType: 'subFrame',
    frameOrigin: 'app://gladoffice',
  }
  const fromSnippet = {
    url: 'https://cdn.example/a.js',
    resourceType: 'script',
    frameOrigin: 'null',
  }
  const fromPlayer = { ...fromSnippet, frameOrigin: 'https://www.youtube.com' }

  it('without a Preview no frame reaches another site', () => {
    for (const request of [player, fromSnippet, fromPlayer])
      expect(mayLeave(own, request, undefined), request.url).toBe(false)
  })

  it('a previewed iframe embed loads from its own site: its frame and what that frame asks for', () => {
    const site = 'https://www.youtube.com'
    expect(mayLeave(own, player, site)).toBe(true)
    expect(mayLeave(own, fromPlayer, site)).toBe(true)
    // the app page frames no other site, nor fetches from the embed's
    expect(mayLeave(own, { ...player, url: 'https://evil.example/?leak' }, site)).toBe(false)
    expect(mayLeave(own, { ...player, resourceType: 'xhr' }, site)).toBe(false)
  })

  it("a previewed snippet's page loads what it needs, but the app page frames no site", () => {
    expect(mayLeave(own, fromSnippet, null)).toBe(true)
    expect(mayLeave(own, { ...fromSnippet, resourceType: 'subFrame' }, null)).toBe(true)
    expect(mayLeave(own, player, null)).toBe(false)
  })

  it('a Preview starts only right after a press, and its end or a new page load refuses again', () => {
    const preview = new EmbedPreview()
    expect(preview.site).toBeUndefined()
    expect(() => preview.start('https://www.youtube.com/embed/x', 5_000, 3_000)).toThrow(/press/)
    expect(() => preview.start(null, 5_000, 0)).toThrow(/press/)
    expect(preview.site).toBeUndefined()
    const first = preview.start('https://www.youtube.com/embed/x', 5_000, 4_500)
    expect(preview.site).toBe('https://www.youtube.com')
    const second = preview.start(null, 6_000, 5_900)
    expect(preview.site).toBeNull()
    // an earlier Preview's end (another editor's, or one replaced) leaves the newer one
    preview.end(first)
    expect(preview.site).toBeNull()
    preview.end(second)
    expect(preview.site).toBeUndefined()
    preview.start(null, 6_500, 5_900)
    preview.end()
    expect(preview.site).toBeUndefined()
    for (const frame of ['http://example.com/', 'javascript:alert(1)', 'not a url'])
      expect(() => preview.start(frame, 7_000, 6_900), frame).toThrow()
    expect(preview.site).toBeUndefined()
  })
})

describe("the updater's requests", () => {
  const release =
    'https://github.com/gladoffice/gladoffice/releases/download/v1.1.0/latest-linux.yml'
  const asset = 'https://release-assets.githubusercontent.com/github-production-release-asset/1/2'

  it("reach GitHub's releases only while a check or download the policy allows runs", () => {
    expect(updaterMayReach(release, true)).toBe(true)
    expect(updaterMayReach(asset, true)).toBe(true)
    expect(updaterMayReach(release, false)).toBe(false)
    expect(updaterMayReach(asset, false)).toBe(false)
  })

  it('reach nothing else: no other site, no plain http, only the test feed it was given', () => {
    for (const url of [
      'https://api.github.com/repos/gladoffice/gladoffice/releases',
      'https://objects.example.com/x',
      'http://github.com/gladoffice/gladoffice/releases',
      'https://font0.gladoffice.com/x',
      'not a url',
    ])
      expect(updaterMayReach(url, true), url).toBe(false)
    const feed = 'http://127.0.0.1:4190/feed/'
    expect(updaterMayReach('http://127.0.0.1:4190/feed/latest-linux.yml', true, feed)).toBe(true)
    expect(updaterMayReach('http://127.0.0.1:4191/x', true, feed)).toBe(false)
    expect(updaterMayReach('http://127.0.0.1:4190/feed/latest-linux.yml', false, feed)).toBe(false)
  })
})
