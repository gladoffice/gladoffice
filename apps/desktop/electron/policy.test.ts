// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OfflineStore } from './offline'
import { NO_PINS } from './offline-pins'
import {
  EmbedPreview,
  ExternalLinks,
  isAppDownload,
  keepOnTheApp,
  mayLeave,
  ownOrigins,
  permissionAllowed,
  publishMayReach,
  signInMayReach,
  updaterMayReach,
  updateTrust,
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

it("a publish reaches only Cloudflare's paths for it, while it runs", () => {
  const api = 'https://api.cloudflare.com/client/v4/accounts'
  const workers = `${api}/${'a'.repeat(32)}/workers`
  const own = [
    `${api}?per_page=50`,
    `${workers}/subdomain`,
    `${workers}/scripts`,
    `${workers}/scripts/my-site`,
    `${workers}/scripts/my-site/assets-upload-session`,
    `${workers}/scripts/my-site/subdomain`,
    `${workers}/assets/upload?base64=true`,
  ]
  for (const url of own) {
    expect(publishMayReach({ url, method: 'GET' }, { requesting: true }), url).toBe(true)
    expect(publishMayReach({ url, method: 'GET' }, { requesting: false }), url).toBe(false)
  }
  for (const url of [
    'https://api.cloudflare.com/client/v4/user/tokens',
    'https://api.cloudflare.com/client/v4/zones',
    `${workers}/scripts/my-site/secrets`,
    `${workers}/scripts/../../storage`,
    `${api}/me/workers/scripts`,
    'https://dash.cloudflare.com/client/v4/accounts',
    'http://api.cloudflare.com/client/v4/accounts',
    'https://api.cloudflare.com.example.com/client/v4/accounts',
    'not an address',
  ])
    expect(publishMayReach({ url, method: 'GET' }, { requesting: true }), url).toBe(false)
})

it("a publish reaches only the repository's own paths at GitHub, while it runs", () => {
  const repository = 'https://api.github.com/repos/ada/bakery.site'
  for (const url of [
    repository,
    'https://api.github.com/repositories/42',
    `${repository}/git/ref/heads/a/b`,
    `${repository}/git/refs/heads/main`,
    `${repository}/git/commits`,
    `${repository}/git/trees/${'a'.repeat(40)}?recursive=1`,
    `${repository}/git/blobs`,
    `${repository}/contents/web/.gladoffice.json`,
  ]) {
    expect(publishMayReach({ url, method: 'GET' }, { requesting: true }), url).toBe(true)
    expect(publishMayReach({ url, method: 'GET' }, { requesting: false }), url).toBe(false)
  }
  for (const url of [
    'https://api.github.com/user',
    'https://api.github.com/user/repos/x',
    `${repository}/actions/secrets`,
    `${repository}/actions/runs/1`,
    `${repository}/commits/main/check-runs`,
    `${repository}/contents/README.md`,
    `${repository}/git/tags`,
    `${repository}/git/refs/../../keys`,
    'https://github.com/repos/ada/bakery',
    'http://api.github.com/repos/ada/bakery',
  ])
    expect(publishMayReach({ url, method: 'GET' }, { requesting: true }), url).toBe(false)
  // a token's repositories and a commit's builds are read, never made
  for (const url of [
    'https://api.github.com/user/repos?sort=pushed',
    `${repository}/commits/${'a'.repeat(40)}/check-runs`,
    `${repository}/actions/runs?head_sha=${'a'.repeat(40)}`,
  ]) {
    expect(publishMayReach({ url, method: 'GET' }, { requesting: true }), url).toBe(true)
    expect(publishMayReach({ url, method: 'GET' }, { requesting: false }), url).toBe(false)
    expect(publishMayReach({ url, method: 'POST' }, { requesting: true }), url).toBe(false)
  }
})

it('a sign-in reaches only its own addresses, while it runs', () => {
  const user = 'https://api.github.com/user'
  for (const [method, url] of [
    ['POST', 'https://github.com/login/device/code'],
    ['POST', 'https://github.com/login/oauth/access_token'],
    ['POST', 'https://api.github.com/credentials/revoke'],
    ['POST', 'https://dash.cloudflare.com/oauth2/token'],
    ['POST', 'https://dash.cloudflare.com/oauth2/revoke'],
    ['GET', user],
    ['GET', `${user}/installations?per_page=100&page=1`],
    ['GET', `${user}/installations/42/repositories?per_page=100&page=1`],
    ['GET', 'https://api.cloudflare.com/client/v4/accounts?per_page=50'],
  ] as const) {
    expect(signInMayReach({ url, method }, { requesting: true }), url).toBe(true)
    expect(signInMayReach({ url, method }, { requesting: false }), url).toBe(false)
    const other = method === 'GET' ? 'DELETE' : 'GET'
    expect(signInMayReach({ url, method: other }, { requesting: true }), url).toBe(false)
    // a publish does not open them
    if (!url.includes('/accounts'))
      expect(publishMayReach({ url, method }, { requesting: true }), url).toBe(false)
  }
  for (const url of [
    `${user}/repos`,
    `${user}/installations/42`,
    'https://github.com/login/device',
    'https://dash.cloudflare.com/oauth2/auth',
    'https://github.com.example.com/login/device/code',
    'not an address',
  ])
    for (const method of ['GET', 'POST'])
      expect(signInMayReach({ url, method }, { requesting: true }), url).toBe(false)
})

it('GraphQL is reached for queries alone, while a call for content is served', () => {
  const ask = (query: unknown, method = 'POST', requesting = true) =>
    publishMayReach(
      {
        url: 'https://api.github.com/graphql',
        method,
        uploadData: [{ bytes: Buffer.from(JSON.stringify({ query })) }],
      },
      { requesting: false },
      { requesting },
    )
  const query = 'query ($owner: String!) { repository(owner: $owner, name: "a") { id } }'
  expect(ask(query)).toBe(true)
  expect(ask(query, 'POST', false)).toBe(false)
  expect(ask(query, 'GET')).toBe(false)
  for (const refused of [
    'mutation { deleteRef(input: {}) { clientMutationId } }',
    `${query} mutation M { a }`,
    '{ viewer { login } }',
    'subscription { a }',
    '# query\nmutation { a }',
    ['query { a }'],
    undefined,
  ])
    expect(ask(refused), String(refused)).toBe(false)
  const url = 'https://api.github.com/graphql'
  const running = { requesting: true }
  expect(publishMayReach({ url, method: 'POST' }, running)).toBe(false)
  const cut = [{ bytes: Buffer.from('{"query":"query') }]
  expect(publishMayReach({ url, method: 'POST', uploadData: cut }, running)).toBe(false)
  const halves = ['{"query":"query { a }', ' mutation { b }"}'].map((half) => ({
    bytes: Buffer.from(half),
  }))
  expect(publishMayReach({ url, method: 'POST', uploadData: halves }, running)).toBe(false)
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

  it('only the app can use MIDI and even it cannot use system exclusive messages', () => {
    const app = 'app://gladoffice/#/music'
    expect(permissionAllowed('midi', app)).toBe(true)
    expect(permissionAllowed('midi', 'https://example.com/')).toBe(false)
    expect(permissionAllowed('midi', 'gladoffice-content://localhost/show.html')).toBe(false)
    expect(permissionAllowed('midiSysex', app)).toBe(false)
  })

  it('the screen stays on for our own page only', () => {
    expect(permissionAllowed('screen-wake-lock', 'app://gladoffice/#/slides')).toBe(true)
    expect(permissionAllowed('screen-wake-lock', 'https://example.com/')).toBe(false)
  })

  it('only the app may tell the end of a timer', () => {
    expect(permissionAllowed('notifications', 'app://gladoffice/#/tools/timer')).toBe(true)
    expect(permissionAllowed('notifications', 'https://example.com/')).toBe(false)
  })

  it('only the app may ask what to share of the screen', () => {
    expect(permissionAllowed('display-capture', 'app://gladoffice/')).toBe(true)
    expect(permissionAllowed('display-capture', 'https://example.com/')).toBe(false)
  })

  it('another origin, or a permission not on the list, is refused', () => {
    expect(permissionAllowed('local-fonts', 'gladoffice-content://localhost/show.html')).toBe(false)
    expect(permissionAllowed('local-fonts', 'app://other/')).toBe(false)
    expect(permissionAllowed('geolocation', 'app://gladoffice/')).toBe(false)
  })

  it('media is the microphone and the camera, for the app only, and no request without its types', () => {
    const at = 'app://gladoffice/#/music'
    expect(permissionAllowed('media', at, ['audio'])).toBe(true)
    expect(permissionAllowed('media', at, ['video'])).toBe(true)
    expect(permissionAllowed('media', at, ['unknown'])).toBe(false)
    expect(permissionAllowed('media', 'https://example.com/', ['video'])).toBe(false)
    expect(permissionAllowed('media', 'gladoffice-content://localhost/show.html', ['video'])).toBe(
      false,
    )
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

  const running = { requesting: true }
  const idle = { requesting: false }

  it("reach GitHub's releases only while a check or download the policy allows runs", () => {
    expect(updaterMayReach(release, running, undefined)).toBe(true)
    expect(updaterMayReach(asset, running, undefined)).toBe(true)
    expect(updaterMayReach(release, idle, undefined)).toBe(false)
    expect(updaterMayReach(asset, idle, undefined)).toBe(false)
  })

  it('Work fully offline: no request leaves the app, update checks included', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-updater-offline-'))
    try {
      const offline = new OfflineStore({
        dir,
        list: NO_PINS,
        fetcher: (() => Promise.reject(new Error('no request'))) as typeof fetch,
      })
      expect(updaterMayReach(release, running, offline)).toBe(true)
      await offline.setNoNetwork(true)
      for (const url of [release, asset]) expect(updaterMayReach(url, running, offline)).toBe(false)
      const feed = 'http://127.0.0.1:4190/feed/'
      expect(updaterMayReach(`${feed}latest-linux.yml`, running, offline, feed)).toBe(false)
      await offline.setNoNetwork(false)
      expect(updaterMayReach(asset, running, offline)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reach nothing else: no other site, no plain http, only the test feed it was given', () => {
    for (const url of [
      'https://api.github.com/repos/gladoffice/gladoffice/releases',
      'https://objects.example.com/x',
      'http://github.com/gladoffice/gladoffice/releases',
      'https://font0.gladoffice.com/x',
      'not a url',
    ])
      expect(updaterMayReach(url, running, undefined), url).toBe(false)
    const feed = 'http://127.0.0.1:4190/feed/'
    const yml = 'http://127.0.0.1:4190/feed/latest-linux.yml'
    expect(updaterMayReach(yml, running, undefined, feed)).toBe(true)
    expect(updaterMayReach('http://127.0.0.1:4191/x', running, undefined, feed)).toBe(false)
    expect(updaterMayReach(yml, idle, undefined, feed)).toBe(false)
  })

  it('a packaged app never takes another update key or feed from its environment', () => {
    const env = {
      GLADOFFICE_UPDATE_URL: 'http://127.0.0.1:4190/feed/',
      GLADOFFICE_UPDATE_PUBLIC_KEY: 'RWTtestkey',
    }
    expect(updateTrust(true, env)).toEqual({ feed: undefined, key: null })
    expect(updateTrust(false, env)).toEqual({
      feed: 'http://127.0.0.1:4190/feed/',
      key: 'RWTtestkey',
    })
    expect(updateTrust(false, {})).toEqual({ feed: undefined, key: null })
  })
})

describe('navigation (desktop-electron.md, Security model)', () => {
  function contents() {
    type Listener = (event: { preventDefault(): void }, ...rest: never[]) => void
    const listeners = new Map<string, Listener>()
    keepOnTheApp({ on: (name: string, listener: Listener) => void listeners.set(name, listener) })
    return (name: string, url = '') => {
      let refused = false
      const event = { preventDefault: () => void (refused = true) }
      // a webview's listener gets its web preferences and parameters, not a URL
      const rest = name === 'will-attach-webview' ? [{}, { src: url }] : [url]
      listeners.get(name)!(event, ...(rest as never[]))
      return refused
    }
  }

  it('will-navigate, will-redirect and will-attach-webview refuse anything but the app origin', () => {
    const refuses = contents()
    for (const event of ['will-navigate', 'will-redirect']) {
      expect(refuses(event, 'app://gladoffice/#/docs'), event).toBe(false)
      for (const url of [
        'https://example.com/',
        'http://gladoffice/',
        'app://evil.example/',
        'file:///etc/passwd',
        'javascript:alert(1)',
        'gladoffice-offline://img0.gladoffice.com/cat.webp',
        'not a url',
      ])
        expect(refuses(event, url), `${event} ${url}`).toBe(true)
    }
    expect(refuses('will-attach-webview', 'app://gladoffice/')).toBe(true)
  })
})
