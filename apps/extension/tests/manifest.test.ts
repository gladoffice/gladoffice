// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CHROME_DEV_EXTENSION_KEY,
  DEV_PAGE_MATCHES,
  DEV_PAGE_ORIGINS,
  FIREFOX_EXTENSION_ID,
  PAGE_MATCHES,
  PAGE_ORIGINS,
} from '@gladoffice/bridge-protocol'
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { manifest } from '../src/manifest'
import { popupView } from '../src/popup-view'

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')) as {
  version: string
}

it('extension manifests ask only for nativeMessaging, storage and gladoffice.com', () => {
  for (const target of ['chrome', 'firefox'] as const) {
    const store = manifest(target, { version, dev: false }) as Record<string, unknown>
    expect(store.manifest_version).toBe(3)
    // storage: the options page's local agent settings (docs/spec/ai-acp.md)
    expect(store.permissions).toEqual(['nativeMessaging', 'storage'])
    expect(store.options_ui).toEqual({ page: 'options.html', open_in_tab: true })
    expect(store).not.toHaveProperty('host_permissions')
    expect(store).not.toHaveProperty('optional_permissions')
    expect(store).not.toHaveProperty('optional_host_permissions')
    expect(store).not.toHaveProperty('externally_connectable')
    expect(store).not.toHaveProperty('web_accessible_resources')
    expect(store).not.toHaveProperty('content_security_policy')
    expect(store).not.toHaveProperty('key')
    expect(store.content_scripts).toEqual([
      { matches: [...PAGE_MATCHES], js: ['content.js'], run_at: 'document_idle' },
    ])
    expect(PAGE_MATCHES).toEqual(['https://gladoffice.com/*'])

    const dev = manifest(target, { version, dev: true }) as Record<string, unknown>
    expect(dev.permissions).toEqual(['nativeMessaging', 'storage'])
    expect((dev.content_scripts as { matches: string[] }[])[0]!.matches).toEqual([
      ...PAGE_MATCHES,
      ...DEV_PAGE_MATCHES,
    ])
  }
  expect(manifest('chrome', { version, dev: false }).background).toEqual({
    service_worker: 'background.js',
  })
  expect(manifest('chrome', { version, dev: true })).toMatchObject({
    key: CHROME_DEV_EXTENSION_KEY,
  })
  const firefox = manifest('firefox', { version, dev: false })
  expect(firefox.background).toEqual({ scripts: ['background.js'] })
  expect(firefox).toMatchObject({
    browser_specific_settings: {
      gecko: {
        id: FIREFOX_EXTENSION_ID,
        data_collection_permissions: { required: ['websiteContent'] },
      },
    },
  })
  expect(firefox).not.toHaveProperty('minimum_chrome_version')
})

it('the popup shows install steps only when the host is missing or refuses the extension', () => {
  const page = { pageId: '1', title: 'Report.docx', focused: true }
  expect(popupView({ host: 'missing', pages: [], clients: 0 })).toEqual({
    status: 'statusMissing',
    install: 'install',
    retry: false,
    pages: [],
  })
  expect(popupView({ host: 'forbidden', pages: [], clients: 0 }).install).toBe('update')
  expect(
    popupView({ host: 'failed', detail: 'Native host has exited.', pages: [], clients: 0 }),
  ).toEqual({
    status: 'statusFailed',
    detail: 'Native host has exited.',
    install: false,
    retry: true,
    pages: [],
  })
  expect(popupView({ host: 'connected', pages: [page], clients: 1 })).toEqual({
    status: 'statusConnected',
    install: false,
    retry: false,
    pages: [{ title: 'Report.docx', isDefault: true }],
  })
})

describe('the build', () => {
  let out: string
  const zip = (target: string) =>
    unzipSync(readFileSync(join(out, `gladoffice-bridge-${target}-${version}.zip`)))
  const json = (files: Record<string, Uint8Array>, path: string) =>
    JSON.parse(strFromU8(files[path]!)) as Record<string, unknown>

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'gladoffice-extension-'))
    execFileSync(
      'bun',
      ['scripts/build.ts', '--out', out, '--dev-origin', 'http://127.0.0.1:4404'],
      { cwd: app, stdio: 'pipe' },
    )
  }, 120_000)
  afterAll(() => {
    rmSync(out, { recursive: true, force: true })
  })

  it('store zips carry the store manifests, every locale and bundled scripts only', () => {
    const en = JSON.parse(readFileSync(join(app, '_locales/en/messages.json'), 'utf8')) as object
    for (const target of ['chrome', 'firefox'] as const) {
      const files = zip(target)
      expect(json(files, 'manifest.json')).toEqual(manifest(target, { version, dev: false }))
      const text = Object.entries(files)
        .filter(([path]) => /\.(js|json|html)$/.test(path))
        .map(([, data]) => strFromU8(data))
        .join('\n')
      expect(text).not.toMatch(/localhost|127\.0\.0\.1/)
      for (const name of ['background.js', 'content.js', 'popup.js', 'options.js']) {
        const code = strFromU8(files[name]!)
        // one plain script: no modules, no remote code, no eval
        expect(code, name).not.toMatch(/^\s*(import|export)\s/m)
        expect(code, name).not.toMatch(
          /\beval\s*\(|new Function\b|importScripts|https?:\/\/(?!gladoffice\.com)/,
        )
      }
      expect(strFromU8(files['popup.html']!)).not.toMatch(/<script>|https?:/)
      expect(strFromU8(files['options.html']!)).not.toMatch(/<script>|https?:/)
      const locales = Object.keys(files)
        .filter((path) => path.startsWith('_locales/'))
        .map((path) => path.split('/')[1])
      expect(locales).toHaveLength(22)
      for (const path of Object.keys(files).filter((p) => p.startsWith('_locales/')))
        expect(Object.keys(json(files, path)), path).toEqual(Object.keys(en))
      for (const size of [16, 32, 48, 128]) expect(files[`icons/icon-${size}.png`]).toBeDefined()
    }
    // Traditional Chinese is generated from Simplified Chinese
    const zhTw = json(zip('chrome'), '_locales/zh_TW/messages.json') as Record<
      string,
      { message: string }
    >
    expect(zhTw.statusConnecting!.message).not.toEqual(
      (json(zip('chrome'), '_locales/zh_CN/messages.json') as typeof zhTw).statusConnecting!
        .message,
    )
  })

  it('development builds run on localhost too and never go into a zip', () => {
    for (const target of ['chrome', 'firefox'] as const) {
      const dev = JSON.parse(readFileSync(join(out, `dev-${target}/manifest.json`), 'utf8'))
      expect(dev).toEqual(manifest(target, { version, dev: true }))
      // its background admits exact origins only: the store's, the dev server's, the
      // preview's and the one given (browser-bridge.md, Page origins)
      const background = readFileSync(join(out, `dev-${target}/background.js`), 'utf8')
      for (const origin of [...PAGE_ORIGINS, ...DEV_PAGE_ORIGINS, 'http://127.0.0.1:4404'])
        expect(background).toContain(JSON.stringify(origin))
      expect(background).not.toContain('"http://localhost"')
      expect(strFromU8(zip(target)['background.js']!)).toContain(JSON.stringify([...PAGE_ORIGINS]))
    }
    expect(() =>
      execFileSync(
        'bun',
        ['scripts/build.ts', '--out', join(out, 'bad'), '--dev-origin', 'http://evil.test:80'],
        { cwd: app, stdio: 'pipe' },
      ),
    ).toThrow()
  }, 120_000)

  it('the same sources build the same zips', () => {
    const first = readFileSync(join(out, `gladoffice-bridge-chrome-${version}.zip`))
    // from the repository root too: Bun names each module relative to the working directory
    execFileSync('bun', ['apps/extension/scripts/build.ts', '--out', out], {
      cwd: resolve(app, '../..'),
      stdio: 'pipe',
    })
    expect(readFileSync(join(out, `gladoffice-bridge-chrome-${version}.zip`)).equals(first)).toBe(
      true,
    )
  }, 120_000)
})
