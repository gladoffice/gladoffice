// SPDX-License-Identifier: Apache-2.0
// Chromium with the unpacked development extension and a native host of the test's
// choosing (docs/spec/browser-bridge.md), for the specs that need the real extension.
import {
  NATIVE_HOST_NAME,
  chromeAllowedOrigins,
  isDevPageOrigin,
} from '@gladoffice/bridge-protocol'
import { chromium, test, type BrowserContext } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { repoRoot } from './helpers'

interface ExtensionProfiles {
  /** The spec's temporary folder (profiles, launchers, endpoint folders). */
  root(): string
  /**
   * A Chromium profile with the development extension and, given one, a native host: the
   * fake host relaying to a port of this test, or a shell line that starts another one.
   */
  launch(name: string, host?: number | { exec: string }): Promise<BrowserContext>
}

/** Build the extension once for the spec (beforeAll) and remove its folder after (afterAll). */
export function useExtension(): ExtensionProfiles {
  let root = ''
  let extension = ''
  test.beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'gladoffice-bridge-e2e-'))
    const out = join(root, 'build')
    // the development build admits exact origins only: add the preview this run tests
    const origin = new URL(process.env.GLADOFFICE_TEST_URL ?? 'http://127.0.0.1:4174').origin
    const devOrigin = isDevPageOrigin(origin) ? ['--dev-origin', origin] : []
    execFileSync('bun', ['apps/extension/scripts/build.ts', '--out', out, ...devOrigin], {
      cwd: repoRoot,
      stdio: 'pipe',
    })
    extension = join(out, 'dev-chrome')
  })
  // Playwright runs afterAll even when a skip kept beforeAll from running.
  test.afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true })
  })
  return {
    root: () => root,
    async launch(name, host) {
      const profile = join(root, name)
      if (host !== undefined) {
        const hosts = join(profile, 'NativeMessagingHosts')
        mkdirSync(hosts, { recursive: true })
        const launcher = join(root, `${name}-host.sh`)
        const fake = resolve(repoRoot, 'e2e/web/fixtures/fake-bridge-host.mjs')
        const line =
          typeof host === 'number' ? `exec "${process.execPath}" "${fake}" ${host} "$@"` : host.exec
        writeFileSync(launcher, `#!/bin/sh\n${line}\n`, { mode: 0o755 })
        writeFileSync(
          join(hosts, `${NATIVE_HOST_NAME}.json`),
          JSON.stringify({
            name: NATIVE_HOST_NAME,
            description: 'GladOffice bridge test host',
            path: launcher,
            type: 'stdio',
            allowed_origins: chromeAllowedOrigins(),
          }),
        )
      }
      const context = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: true,
        args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
      })
      if (!context.serviceWorkers().length) await context.waitForEvent('serviceworker')
      return context
    },
  }
}
