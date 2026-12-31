// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { desktopCsp, serveApp, serveContent } from './serve'

const base = mkdtempSync(join(tmpdir(), 'gladoffice-serve-'))
const dist = join(base, 'dist')
const content = join(base, 'dist-usercontent')
const theme = 'document.documentElement.dataset.theme = "dark"'
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:"
mkdirSync(join(dist, 'assets'), { recursive: true })
mkdirSync(join(dist, 'pdf'), { recursive: true })
mkdirSync(content)
writeFileSync(
  join(dist, 'index.html'),
  `<!doctype html><script>${theme}</script><script type="module" src="./assets/home.js"></script>`,
)
writeFileSync(join(dist, 'pdf', 'index.html'), '<!doctype html><p>pdf</p>')
writeFileSync(join(dist, 'assets', 'home.js'), 'export {}')
writeFileSync(join(dist, 'assets', 'worker.mjs'), 'export {}')
writeFileSync(join(dist, 'assets', 'engine.wasm'), new Uint8Array([0, 97, 115, 109]))
writeFileSync(join(dist, 'clip.mp4'), new Uint8Array([0]))
writeFileSync(join(dist, 'range.bin'), new Uint8Array(Array.from({ length: 100 }, (_, i) => i)))
writeFileSync(join(base, 'secret.txt'), 'secret')
mkdirSync(join(dist, 'sub'))
writeFileSync(join(base, 'outside.html'), '<p>outside</p>')
// Windows makes a link to a file only with a privilege a runner may lack
let linked = true
try {
  symlinkSync(join(base, 'secret.txt'), join(dist, 'out.txt'))
  // a folder inside whose index is a link to a page outside
  symlinkSync(join(base, 'outside.html'), join(dist, 'sub', 'index.html'))
} catch (error) {
  if (process.platform !== 'win32') throw error
  linked = false
}
writeFileSync(join(content, 'show.abc.html'), '<p>show</p>')
writeFileSync(
  join(content, 'desktop-headers.json'),
  JSON.stringify({
    'show.abc.html': {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; sandbox allow-scripts",
    },
  }),
)
afterAll(() => rmSync(base, { recursive: true, force: true }))

const app = (path: string, init?: RequestInit) =>
  serveApp(dist, CSP, new Request(`app://gladoffice${path}`, init))

describe('the app scheme', () => {
  it('every response carries the isolation headers and the CSP', async () => {
    for (const path of ['/', '/assets/home.js', '/assets/worker.mjs', '/missing.js']) {
      const response = await app(path)
      expect(response.headers.get('Cross-Origin-Opener-Policy'), path).toBe('same-origin')
      expect(response.headers.get('Cross-Origin-Embedder-Policy'), path).toBe('require-corp')
      expect(response.headers.get('Cross-Origin-Resource-Policy'), path).toBe('same-origin')
      expect(response.headers.get('Content-Security-Policy'), path).toContain("default-src 'self'")
      expect(response.headers.get('X-Content-Type-Options'), path).toBe('nosniff')
      expect(response.headers.get('Referrer-Policy'), path).toBe('no-referrer')
      expect(response.headers.get('Permissions-Policy'), path).toBe(
        'camera=(self), microphone=(self), geolocation=(), payment=()',
      )
    }
  })

  it('types by extension: JavaScript for .js and .mjs, application/wasm for .wasm', async () => {
    expect((await app('/assets/home.js')).headers.get('Content-Type')).toMatch(/^text\/javascript/)
    expect((await app('/assets/worker.mjs')).headers.get('Content-Type')).toMatch(
      /^text\/javascript/,
    )
    expect((await app('/assets/engine.wasm')).headers.get('Content-Type')).toBe('application/wasm')
    expect((await app('/clip.mp4')).headers.get('Content-Type')).toBe('video/mp4')
  })

  it('a missing chunk answers 404 with the scripts’ headers', async () => {
    const response = await app('/assets/gone-1234.js')
    expect(response.status).toBe(404)
    expect(response.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp')
    expect(await response.text()).toBe('')
  })

  it('the app page answers with a query, a folder with its index and a route with the app page', async () => {
    for (const path of ['/', '/?release=abc', '/index.html', '/home']) {
      const response = await app(path)
      expect(response.status, path).toBe(200)
      expect(await response.text(), path).toContain('home.js')
    }
    expect(await (await app('/pdf/')).text()).toContain('pdf')
  })

  it('an inline script is allowed by its hash in the HTML response, and only there', async () => {
    const hash = createHash('sha256').update(theme).digest('base64')
    const page = (await app('/')).headers.get('Content-Security-Policy')!
    expect(page).toContain(`script-src 'self' 'wasm-unsafe-eval' blob: 'sha256-${hash}'`)
    expect(page).not.toContain('unsafe-inline')
    expect((await app('/assets/home.js')).headers.get('Content-Security-Policy')).toBe(CSP)
  })

  it('no path outside dist: encoded dot segments, a symlink out, a linked index, another host', async () => {
    // encoded slashes survive the URL parser, so these reach the path check itself: without
    // it each would read base/secret.txt
    // and a backslash, a separator on Windows, which the app: scheme's URL keeps as it is
    for (const path of [
      '/..%2fsecret.txt',
      '/%2e%2e%2fsecret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/..%5csecret.txt',
      '/assets/..%5c..%5csecret.txt',
      '/..\\secret.txt',
    ])
      expect((await app(path)).status, path).toBe(404)
    if (linked) {
      expect((await app('/out.txt')).status).toBe(404)
      for (const path of ['/sub/', '/sub', '/sub/index.html'])
        expect((await app(path)).status, path).toBe(404)
    }
    const other = await serveApp(dist, CSP, new Request('app://other/index.html'))
    expect(other.status).toBe(404)
  })

  it('answers a byte range with 206, and an unsatisfiable one with 416', async () => {
    const part = await app('/range.bin', { headers: { Range: 'bytes=10-19' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('Content-Range')).toBe('bytes 10-19/100')
    expect(part.headers.get('Content-Length')).toBe('10')
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([
      10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
    ])
    const tail = await app('/range.bin', { headers: { Range: 'bytes=-5' } })
    expect([...new Uint8Array(await tail.arrayBuffer())]).toEqual([95, 96, 97, 98, 99])
    const open = await app('/range.bin', { headers: { Range: 'bytes=98-' } })
    expect(open.headers.get('Content-Range')).toBe('bytes 98-99/100')
    const whole = await app('/range.bin')
    expect(whole.status).toBe(200)
    expect(whole.headers.get('Accept-Ranges')).toBe('bytes')
    expect((await whole.arrayBuffer()).byteLength).toBe(100)
    const beyond = await app('/range.bin', { headers: { Range: 'bytes=100-' } })
    expect(beyond.status).toBe(416)
    expect(beyond.headers.get('Content-Range')).toBe('bytes */100')
  })
})

describe('the content scheme', () => {
  const page = (path: string) =>
    serveContent(content, new Request(`gladoffice-content://localhost${path}`))

  it('serves only the listed pages, each with its own headers', async () => {
    const response = await page('/show.abc.html')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox allow-scripts')
    expect(await response.text()).toBe('<p>show</p>')
    for (const path of ['/', '/desktop-headers.json', '/missing.html', '/../dist/index.html'])
      expect((await page(path)).status, path).toBe(404)
    const other = await serveContent(
      content,
      new Request('gladoffice-content://evil/show.abc.html'),
    )
    expect(other.status).toBe(404)
  })

  it('a page may be framed by the app only', async () => {
    const policy = (await page('/show.abc.html')).headers.get('Content-Security-Policy')!
    expect(policy).toContain('frame-ancestors app://gladoffice')
  })

  it('a missing header file is read again on the next request', async () => {
    const later = join(base, 'later')
    mkdirSync(later)
    const show = () =>
      serveContent(later, new Request('gladoffice-content://localhost/show.abc.html'))
    expect((await show()).status).toBe(404)
    writeFileSync(join(later, 'show.abc.html'), '<p>show</p>')
    writeFileSync(join(later, 'desktop-headers.json'), JSON.stringify({ 'show.abc.html': {} }))
    expect((await show()).status).toBe(200)
  })
})

describe('the desktop CSP', () => {
  // enforced in the app as on the web, with the same policies
  const TRUSTED_TYPES = /require-trusted-types-for 'script'; trusted-types [\w -]+/.exec(
    readFileSync(resolve(import.meta.dirname, '../../web/public/_headers'), 'utf8'),
  )![0]

  it('drops the Tauri IPC and the Windows content address, and keeps the content scheme', () => {
    const csp = desktopCsp(
      "connect-src 'self' ipc: http://ipc.localhost blob:; frame-src 'self' blob: https: gladoffice-content: http://gladoffice-content.localhost",
    )
    expect(csp).toBe(
      `connect-src 'self' blob:; frame-src 'self' blob: https: gladoffice-content:; frame-ancestors 'self'; ${TRUSTED_TYPES}`,
    )
  })

  it('the desktop CSP lets our sites answer from disk wherever it names them', () => {
    expect(desktopCsp("img-src 'self' https://img0.gladoffice.com; frame-src https:")).toBe(
      `img-src 'self' https://img0.gladoffice.com gladoffice-offline:; frame-src https:; frame-ancestors 'self'; ${TRUSTED_TYPES}`,
    )
  })
})
