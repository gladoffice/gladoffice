// SPDX-License-Identifier: Apache-2.0
// docs/spec/publish-site.md, 5. Cloudflare is the core's own fake; the export runs in the local
// browser, as `convert --to html` does.
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ACCOUNT, fakeCloudflare, TOKEN } from '../../cloud-storage/tests/fake-cloudflare'
import { findBrowser } from '../src/formats/diagrams'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

const browser = !!findBrowser()
const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', CLOUDFLARE_API_TOKEN: TOKEN }
const own = { account: ACCOUNT, name: 'bakery' }
const address = 'https://bakery.bakery.workers.dev'

let cloud: ReturnType<typeof fakeCloudflare>
beforeEach(() => {
  cloud = fakeCloudflare()
  vi.stubGlobal('fetch', cloud.fetch)
})
afterEach(() => vi.unstubAllGlobals())

async function design(kind = 'site', edit?: (doc: any) => void) {
  const file = join(tempDir(), 'Bakery.glad')
  const made = await run(['design', 'create', '--kind', kind, '--blank', '800x600', '--out', file])
  expect(made.code, made.stderr).toBe(0)
  if (edit) {
    const doc = await readGladFile(file)
    edit(doc)
    await writeGladFile(file, doc)
  }
  return file
}
const publish = (file: string, ...more: string[]) =>
  run(['publish', file, '--cloudflare', '--json', ...more], { env })

it.skipIf(!browser)(
  'publish puts the design’s website folder on the web and prints the address',
  async () => {
    const file = await design()
    const done = await run(['publish', file, '--cloudflare', '--name', 'bakery'], { env })
    expect(done.code, done.stderr).toBe(0)
    expect(done.stdout.split('\n')[0]).toBe(address)
    expect(done.stdout + done.stderr).not.toContain(TOKEN)
    expect(cloud.visit('bakery', '/index.html')!.text).toContain('<html')
    expect((await readGladFile(file)).site).toEqual({
      publish: { cloudflare: { ...own, address } },
    })
  },
  120_000,
)

it.skipIf(!browser)(
  'publishing again needs no name and sends only what changed',
  async () => {
    const file = await design()
    const first = (await publish(file, '--name', 'bakery')).json()
    expect(first.detail).toMatchObject({ ...own, address })
    expect(first.detail.uploaded).toBeGreaterThan(0)
    const again = await publish(file)
    expect(again.code, again.stdout).toBe(0)
    expect(again.json().detail).toMatchObject({ ...own, address, uploaded: 0 })
  },
  120_000,
)

it.skipIf(!browser)(
  'a Worker the document did not publish needs --replace',
  async () => {
    await publish(await design(), '--name', 'bakery')
    const other = await design('site', (doc) => (doc.name = 'Other'))
    const refused = await publish(other, '--name', 'bakery')
    expect(refused.code).toBe(2)
    expect(refused.json().code).toBe('output_exists')
    expect((await readGladFile(other)).site).toBeUndefined()
    const done = await publish(other, '--name', 'bakery', '--replace')
    expect(done.code, done.stdout).toBe(0)
  },
  120_000,
)

it.skipIf(!browser)(
  'an edit saved while the site is sent stays in the file',
  async () => {
    const file = await design()
    let edited = false
    vi.stubGlobal('fetch', async (...asked: Parameters<typeof fetch>) => {
      if (!edited) {
        edited = true
        const doc = await readGladFile(file)
        doc.name = 'Edited meanwhile'
        await writeGladFile(file, doc)
      }
      return cloud.fetch(...asked)
    })
    const done = await publish(file, '--name', 'bakery')
    expect(done.code, done.stdout).toBe(0)
    expect(await readGladFile(file)).toMatchObject({
      name: 'Edited meanwhile',
      site: { publish: { cloudflare: { ...own, address } } },
    })
  },
  120_000,
)

it('the token comes from the environment only', async () => {
  const file = await design()
  const args = ['publish', file, '--cloudflare', '--name', 'bakery', '--json']
  const none = await run(args, { env: { ...env, CLOUDFLARE_API_TOKEN: '' } })
  expect(none.code).toBe(1)
  expect(none.json().message).toContain('CLOUDFLARE_API_TOKEN')
  expect((await run([...args, '--token', TOKEN], { env })).json().code).toBe('unknown_option')
  expect(cloud.log).toEqual([])
})

it('what cannot be published is refused before the export', async () => {
  const file = await design()
  const refusals: [string[], string][] = [
    [['publish'], 'missing_argument'],
    [['publish', file, '--name', 'bakery'], 'missing_argument'],
    [['publish', file, '--cloudflare'], 'missing_argument'],
    [['publish', file, '--cloudflare', '--name', 'My Bakery'], 'invalid_argument'],
    [['publish', file, '--cloudflare', '--name', 'a', '--account', 'me'], 'invalid_argument'],
    [['publish', await design('app'), '--cloudflare', '--name', 'a'], 'unsupported'],
  ]
  for (const [args, code] of refusals)
    expect((await run([...args, '--json'], { env })).json().code, args.join(' ')).toBe(code)
  expect(cloud.log).toEqual([])
})
