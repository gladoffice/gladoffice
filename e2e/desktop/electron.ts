// SPDX-License-Identifier: Apache-2.0
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication, type Page } from '@playwright/test'

const desktop = resolve(__dirname, '../../apps/desktop')
const MAIN = resolve(desktop, 'electron/out/main.cjs')
// the desktop workspace's Electron: in Node its module is the binary's path
const electron = createRequire(resolve(desktop, 'package.json'))('electron') as string

export interface Launched {
  app: ElectronApplication
  page: Page
  close(): Promise<void>
}

/**
 * The app from its development bundle (`bun run --filter @gladoffice/desktop electron:build`)
 * with a temporary userData folder. On Linux it runs without any display, unless
 * GLADOFFICE_E2E_DISPLAY names one to use (an Xvfb's): a test never opens a window on the
 * desktop of the person at the machine.
 */
export async function launchApp(
  extraSwitches: string[] = [],
  extraEnv: Record<string, string> = {},
): Promise<Launched> {
  const userData = await mkdtemp(join(tmpdir(), 'gladoffice-electron-'))
  const env: Record<string, string> = { ...(process.env as Record<string, string>) }
  env.GLADOFFICE_USER_DATA = userData
  Object.assign(env, extraEnv)
  const switches = [...extraSwitches]
  if (process.platform === 'linux') {
    delete env.WAYLAND_DISPLAY
    if (process.env.GLADOFFICE_E2E_DISPLAY) env.DISPLAY = process.env.GLADOFFICE_E2E_DISPLAY
    else {
      delete env.DISPLAY
      // no display means no GL driver: ANGLE's software renderer stands in
      switches.push('--ozone-platform=headless', '--use-angle=swiftshader')
    }
  }
  const app = await _electron.launch({
    executablePath: electron,
    args: [...switches, MAIN],
    env,
  })
  const page = await app.firstWindow()
  return {
    app,
    page,
    async close() {
      // a document with changes keeps the window open (beforeunload), which app.close()
      // waits on for ever: the main process exits instead
      const exited = new Promise((done) => app.process().once('exit', done))
      await app.evaluate(({ app: main }) => void setTimeout(() => main.exit(0), 0))
      await exited
      await rm(userData, { recursive: true, force: true })
    },
  }
}
