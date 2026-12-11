// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process'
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
  userData: string
  close(): Promise<void>
}

/** the environment and switches of a run with this userData folder */
function runOf(userData: string, extraSwitches: string[]) {
  const env: Record<string, string> = { ...(process.env as Record<string, string>) }
  env.GLADOFFICE_USER_DATA = userData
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
  return { env, switches }
}

/**
 * The app from its development bundle (`bun run --filter @gladoffice/desktop electron:build`)
 * with a temporary userData folder, `files` on its command line as a file manager names them.
 * On Linux it runs without any display, unless GLADOFFICE_E2E_DISPLAY names one to use (an
 * Xvfb's): a test never opens a window on the desktop of the person at the machine.
 */
export async function launchApp(
  extraSwitches: string[] = [],
  files: string[] = [],
): Promise<Launched> {
  const userData = await mkdtemp(join(tmpdir(), 'gladoffice-electron-'))
  const { env, switches } = runOf(userData, extraSwitches)
  const app = await _electron.launch({
    executablePath: electron,
    args: [...switches, MAIN, ...files],
    env,
  })
  const page = await app.firstWindow()
  return {
    app,
    page,
    userData,
    async close() {
      // a document with changes keeps the window open (beforeunload), which app.close()
      // waits on for ever: the main process exits instead
      const process = app.process()
      if (process.exitCode === null && process.signalCode === null) {
        const exited = new Promise((done) => process.once('exit', done))
        // the app may be quitting itself already (its window closed)
        await app
          .evaluate(({ app: main }) => void setTimeout(() => main.exit(0), 0))
          .catch(() => undefined)
        await exited
      }
      await rm(userData, { recursive: true, force: true })
    },
  }
}

/** A second start of the app, as the system starts it for `files`: its exit code. */
export function launchAgain(launched: Launched, files: string[]): Promise<number | null> {
  const { env, switches } = runOf(launched.userData, [])
  const second = spawn(electron, [...switches, MAIN, ...files], { env, stdio: 'ignore' })
  return new Promise((done, fail) => {
    second.once('error', fail)
    second.once('exit', (code) => done(code))
  })
}
