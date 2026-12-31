// SPDX-License-Identifier: Apache-2.0
// docs/RELEASE.md, The same from the command line. GitHub and the site are a fake `fetch`.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

const env = { GLADOFFICE_AUDIT_LOG: 'off' }
const APP = {
  'dist/404.html': '<html>not found</html>',
  'dist/assets/app-1a2b.js': 'console.log(1)',
  'dist/assets/engine.wasm': 'wasm',
  'dist/icons/logo.png': 'png',
  'dist-help/help.html': '<html>help</html>',
  'dist-img/a.webp': 'picture',
}
/** where gladoffice.com serves the files of APP */
const SITE: Record<string, string> = {
  'https://gladoffice.com/404.html': APP['dist/404.html'],
  'https://gladoffice.com/assets/app-1a2b.js': APP['dist/assets/app-1a2b.js'],
  'https://gladoffice.com/assets/engine.wasm': APP['dist/assets/engine.wasm'],
  'https://gladoffice.com/icons/logo.png': APP['dist/icons/logo.png'],
  'https://gladoffice.com/help': APP['dist-help/help.html'],
}
const MANIFEST = Object.entries(APP)
  .map(([path, text]) => `${createHash('sha256').update(text).digest('hex')}  ${path}`)
  .sort((a, b) => (a.slice(66) < b.slice(66) ? -1 : 1))
  .map((line) => `${line}\n`)
  .join('')

const LIST =
  'https://github.com/gladoffice/gladoffice/releases/download/v2/gladoffice-web-manifest.txt'
const RELEASES = [
  { tag_name: 'v3', assets: [{ name: 'GladOffice.exe', browser_download_url: 'https://x/' }] },
  { tag_name: 'v2', assets: [{ name: 'gladoffice-web-manifest.txt', browser_download_url: LIST }] },
]

/** answers for `pages`, 404 for anything else; gives the addresses asked for */
function network(pages: Record<string, string>): string[] {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(input)
    if (input.startsWith('https://api.github.com/')) return Response.json(RELEASES)
    const text = input === LIST ? MANIFEST : pages[input]
    return new Response(text ?? '', { status: text === undefined ? 404 : 200 })
  })
  return asked
}
afterEach(() => vi.unstubAllGlobals())

it("verify-site compares the app's code with the newest release that has a file list", async () => {
  const asked = network(SITE)
  const r = await run(['verify-site', 'https://gladoffice.com/new/docs', '--json'], { env })
  expect(r.code, r.stdout).toBe(0)
  expect(r.json().detail).toMatchObject({
    site: 'https://gladoffice.com/',
    release: 'v2',
    manifest_sha256: createHash('sha256').update(MANIFEST).digest('hex'),
    checked: 3,
    not_checked: 2,
    problem_count: 0,
  })
  expect(asked).not.toContain('https://gladoffice.com/icons/logo.png')
  expect(asked).not.toContain('https://gladoffice.com/help')
})

it('verify-site --all checks every file the address serves', async () => {
  network(SITE)
  const r = await run(['verify-site', 'https://gladoffice.com', '--all', '--json'], { env })
  expect(r.code, r.stdout).toBe(0)
  expect(r.json().detail).toMatchObject({ checked: 5, not_checked: 0 })
})

it('a changed and a missing file exit 2 and are named', async () => {
  const pages: Record<string, string> = {
    ...SITE,
    'https://gladoffice.com/assets/app-1a2b.js': 'steal()',
  }
  delete pages['https://gladoffice.com/assets/engine.wasm']
  network(pages)
  const r = await run(['verify-site', 'https://gladoffice.com', '--json'], { env })
  expect(r.code).toBe(2)
  expect(r.json()).toMatchObject({
    code: 'invalid_file',
    detail: {
      problem_count: 2,
      problems: [
        { kind: 'differs', path: 'dist/assets/app-1a2b.js' },
        { kind: 'missing', path: 'dist/assets/engine.wasm' },
      ],
    },
  })
  const text = await run(['verify-site', 'https://gladoffice.com'], { env })
  expect(text.stderr).toContain('DIFFERS dist/assets/app-1a2b.js')
  expect(text.stderr).toContain('MISSING dist/assets/engine.wasm')
})

it('verify-site takes a downloaded list and a copy of the app on another host', async () => {
  const file = join(tempDir(), 'list.txt')
  writeFileSync(file, MANIFEST)
  const asked = network(
    Object.fromEntries(
      Object.entries(SITE).map(([url, text]) => [
        url.replace('https://gladoffice.com/', 'http://office.example/app/'),
        text,
      ]),
    ),
  )
  const r = await run(['verify-site', 'http://office.example/app', '--manifest', file, '--json'], {
    env,
  })
  expect(r.code, r.stdout).toBe(0)
  expect(r.json().detail).toMatchObject({ checked: 3 })
  expect(r.json().detail).not.toHaveProperty('release')
  expect(asked.every((url) => url.startsWith('http://office.example/app/'))).toBe(true)
})

it('an address, a list or a site that cannot be read is said at once', async () => {
  const asked = network({})
  const noScheme = await run(['verify-site', 'gladoffice.com', '--json'], { env })
  expect(noScheme.json()).toMatchObject({ code: 'invalid_argument', exit_code: 1 })
  const pictures = await run(['verify-site', 'https://img0.gladoffice.com', '--json'], { env })
  expect(pictures.json()).toMatchObject({ code: 'invalid_argument' })
  expect(pictures.json().suggestion).toContain('--all')

  const file = join(tempDir(), 'list.txt')
  writeFileSync(file, 'not a list\n')
  const broken = await run(
    ['verify-site', 'https://gladoffice.com', '--manifest', file, '--json'],
    { env },
  )
  expect(broken.json()).toMatchObject({ code: 'invalid_file' })

  asked.length = 0
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(input)
    if (input.startsWith('https://api.github.com/')) return Response.json(RELEASES)
    if (input === LIST) return new Response(MANIFEST)
    return new Response('', { status: 403 })
  })
  const shut = await run(['verify-site', 'https://gladoffice.com', '--json'], { env })
  expect(shut.json()).toMatchObject({ code: 'conversion_failed', exit_code: 3 })
  expect(shut.json().message).toContain('HTTP 403')
  // the release list, the file list and one file of the site
  expect(asked).toHaveLength(3)

  vi.stubGlobal('fetch', async () => {
    throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
  })
  const offline = await run(['verify-site', 'https://gladoffice.com', '--json'], { env })
  expect(offline.json()).toMatchObject({ code: 'conversion_failed' })
  expect(offline.json().message).toContain('ENOTFOUND')
  expect(offline.json().suggestion).toContain('--manifest')
})
