// SPDX-License-Identifier: Apache-2.0
// What a build with and without Google Drive writes (docs/spec/cloud-storage.md, 1 and 3).
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cloudStorage, cloudStorageSetup, writeCloudStorage } from '../config/cloud-storage'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'

const site = 'https://gladoffice.com/'
const env = {
  GLADOFFICE_GOOGLE_CLIENT_ID: '42-abc.apps.googleusercontent.com',
  GLADOFFICE_GOOGLE_PICKER_KEY: 'picker-key',
}
let dir: string
const dist = () => join(dir, 'dist')
const helper = () => join(dir, 'dist-drive')
const headers = (folder: string, path: string) =>
  headersForPath(parseStaticHeaders(readFileSync(join(folder, '_headers'), 'utf8')), path)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gladoffice-cloud-'))
  cpSync(resolve(import.meta.dirname, '../public/_headers'), join(dist(), '_headers'))
})
afterEach(() => rmSync(dir, { recursive: true }))

/** the modules that show and load Google Drive, bundled as a build with `setup` does */
async function shellCode(setup: ReturnType<typeof cloudStorageSetup>) {
  const result = await build({
    root: resolve(import.meta.dirname, '..'),
    configFile: false,
    logLevel: 'silent',
    define: { __GLADOFFICE_CLOUD_STORAGE__: JSON.stringify(setup?.app ?? null) },
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: 'virtual:menus',
        // the shell around it, which this test does not build
        external: [/\/src\/(?:lib|i18n)\//, /\/lib\/|strings\.svelte/],
        preserveEntrySignatures: 'strict',
      },
    },
    worker: { format: 'es' },
    plugins: [
      cloudStorage(dist(), helper(), setup),
      {
        name: 'menus',
        resolveId: (id) => (id === 'virtual:menus' ? id : undefined),
        load: (id) =>
          id === 'virtual:menus'
            ? `import { cloudHere } from '/src/cloud/here.ts'
               export { openFromCloud, saveToCloud } from '/src/cloud/commands.ts'
               export const read = async () => (await import('/src/cloud/host.ts')).read
               export const menu = cloudHere ? 'the menu row' : 'none'`
            : undefined,
      },
    ],
  })
  return JSON.stringify(result)
}

it('without a client id the build has no page, header, worker or menu row of it', async () => {
  for (const missing of [
    {},
    { ...env, GLADOFFICE_GOOGLE_CLIENT_ID: '' },
    { ...env, GLADOFFICE_GOOGLE_PICKER_KEY: undefined },
    // the desktop and mobile apps' build, which has a client of its own
    { ...env, GLADOFFICE_MODELS_URL: 'https://models.example/' },
  ]) {
    const setup = cloudStorageSetup(missing, site)
    expect(setup).toBeNull()
    const before = readFileSync(join(dist(), '_headers'), 'utf8')
    writeCloudStorage(dist(), helper(), setup)
    expect(readFileSync(join(dist(), '_headers'), 'utf8')).toBe(before)
    expect(before).not.toMatch(/google/i)
    expect(readdirSync(dist())).toEqual(['_headers'])
    expect(existsSync(helper())).toBe(false)
  }
  const code = await shellCode(null)
  expect(code).not.toContain('the menu row')
  expect(code).not.toContain('drive.worker')
  expect(code).not.toMatch(/google/i)
  // the same with one shows that this looks at the right thing
  const configured = await shellCode(cloudStorageSetup(env, site))
  expect(configured).toContain('the menu row')
  expect(configured).toContain('drive.worker')
})

it('only the worker may connect to Google, and the helper names Google’s hosts only', () => {
  const setup = cloudStorageSetup(env, site)!
  writeCloudStorage(dist(), helper(), setup)
  const worker = headers(dist(), '/assets/drive.worker-Ab12.js')
  // two policies, which both apply: the site's, then this one
  expect(worker['Content-Security-Policy']).toMatch(/, connect-src https:\/\/www\.googleapis\.com$/)
  for (const path of ['/', '/editor.html', '/assets/index-Ab12.js', '/cloud-return.html'])
    expect(headers(dist(), path)['Content-Security-Policy']).not.toMatch(/google/i)
  const own = headers(helper(), '/')
  expect(own['Cross-Origin-Embedder-Policy']).toBeUndefined()
  expect(own['Referrer-Policy']).toBe('no-referrer')
  const hosts = own['Content-Security-Policy']!.match(/https:\/\/[^\s;]+/g)!
  for (const host of hosts) expect(host).toMatch(/\.(?:google|gstatic|googleusercontent)\.com$/)
  expect(own['Content-Security-Policy']).toContain("frame-ancestors 'none'")
})

it('the pages carry the answer to the app’s address only, and no script in their markup', () => {
  const setup = cloudStorageSetup(env, site)!
  expect(setup.app).toEqual({
    api: 'https://www.googleapis.com',
    site: { app: 'https://gladoffice.com', helper: 'https://drive.gladoffice.com/' },
  })
  expect(setup.helper).toMatchObject({
    own: 'https://drive.gladoffice.com/',
    back: 'https://gladoffice.com/cloud-return.html',
    project: '42',
  })
  writeCloudStorage(dist(), helper(), setup)
  expect(readdirSync(helper()).sort()).toEqual(['_headers', 'drive.js', 'index.html'])
  for (const page of [join(helper(), 'index.html'), join(dist(), 'cloud-return.html')])
    expect(readFileSync(page, 'utf8')).toMatch(/<script src="[\w./-]+" defer><\/script>/)
  const script = readFileSync(join(helper(), 'drive.js'), 'utf8')
  expect(script).toContain('https://gladoffice.com/cloud-return.html')
  expect(script).not.toMatch(/localStorage|console\./)
  // a build without it takes an earlier build's helper site away
  writeCloudStorage(dist(), helper(), null)
  expect(existsSync(helper())).toBe(false)
})

it('the desktop app’s build has its own client, and neither page nor header', () => {
  const desktop = {
    ...env,
    GLADOFFICE_MODELS_URL: 'https://models.example/',
    GLADOFFICE_GOOGLE_DESKTOP_CLIENT_ID: 'desk',
  }
  expect(cloudStorageSetup(desktop, site)).toBeNull()
  const setup = cloudStorageSetup(
    { ...desktop, GLADOFFICE_GOOGLE_DESKTOP_CLIENT_SECRET: 'public' },
    site,
  )
  expect(setup).toEqual({
    app: {
      api: 'https://www.googleapis.com',
      desktop: { client: 'desk', secret: 'public', tokens: 'https://oauth2.googleapis.com/token' },
    },
  })
  writeCloudStorage(dist(), helper(), setup)
  expect(readdirSync(dist())).toEqual(['_headers'])
  expect(readFileSync(join(dist(), '_headers'), 'utf8')).not.toMatch(/google/i)
  expect(existsSync(helper())).toBe(false)
})
