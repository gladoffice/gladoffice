// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, errors, type ElectronApplication, type Page } from '@playwright/test'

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
function runOf(userData: string, extraSwitches: string[], extraEnv: Record<string, string> = {}) {
  const env: Record<string, string> = { ...(process.env as Record<string, string>) }
  env.GLADOFFICE_USER_DATA = userData
  // no session bus: the shortcut portal's question about the quick bar's shortcut and Show in
  // folder's file manager would appear on the desktop of the person at the machine. A spec that
  // needs a bus starts its own (dbus-run-session) and names it in extraEnv
  if (process.platform === 'linux') env.DBUS_SESSION_BUS_ADDRESS = 'unix:path=/nonexistent'
  Object.assign(env, extraEnv)
  const switches = [...extraSwitches]
  if (process.platform === 'linux') {
    // GTK draws the system dialogs, and without a name it takes `wayland-0`, the desktop of the
    // person at the machine: only a name nobody serves keeps it away
    env.WAYLAND_DISPLAY = 'gladoffice-e2e-none'
    delete env.XDG_SESSION_TYPE
    if (process.env.GLADOFFICE_E2E_DISPLAY) env.DISPLAY = process.env.GLADOFFICE_E2E_DISPLAY
    else {
      delete env.DISPLAY
      // no display means no GL driver: ANGLE's software renderer stands in
      switches.push('--ozone-platform=headless', '--use-angle=swiftshader')
    }
  }
  return { env, switches }
}

const START_MS = 60_000

/**
 * Playwright leaves promises of its own unhandled when a launch times out or a page crashes, and
 * its runner would fail the test for them: those that begin with `words` are let go.
 */
export async function lettingGo<T>(words: string, run: () => Promise<T>): Promise<T> {
  const listeners = process.listeners('unhandledRejection')
  const others = (reason: unknown, promise: Promise<unknown>) => {
    if (reason instanceof Error && reason.message.startsWith(words)) return
    for (const listener of listeners) listener(reason, promise)
  }
  process.removeAllListeners('unhandledRejection').on('unhandledRejection', others)
  try {
    return await run()
  } finally {
    process.off('unhandledRejection', others)
    for (const listener of listeners) process.on('unhandledRejection', listener)
  }
}

/**
 * Playwright waits three minutes for a start by default, the whole time of a test. One that
 * hangs is killed after a minute and tried once more; an app that ends by itself is not.
 */
async function start(
  options: Parameters<typeof _electron.launch>[0],
): Promise<ElectronApplication> {
  const limited = { ...options, timeout: START_MS }
  try {
    return await lettingGo(`Timeout ${START_MS}ms exceeded`, () => _electron.launch(limited))
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error
    console.warn(`The app did not start within ${START_MS / 1000} s: started once more`)
  }
  return _electron.launch(limited)
}

/**
 * The app from its development bundle (`bun run --filter @gladoffice/desktop electron:build`)
 * with a temporary userData folder (or an earlier run's, to start the app again), `files` on
 * its command line as a file manager names them. On Linux it runs without any display, unless
 * GLADOFFICE_E2E_DISPLAY names one to use (an Xvfb's): a test never opens a window on the
 * desktop of the person at the machine.
 */
export async function launchApp(
  extraSwitches: string[] = [],
  files: string[] = [],
  earlierUserData?: string,
  extraEnv: Record<string, string> = {},
): Promise<Launched> {
  const userData = earlierUserData ?? (await mkdtemp(join(tmpdir(), 'gladoffice-electron-')))
  const { env, switches } = runOf(userData, extraSwitches, extraEnv)
  const app = await start({
    executablePath: electron,
    args: [...switches, MAIN, ...files],
    env,
  })
  // kept now: Playwright forgets it once the app has quit by itself
  const process = app.process()
  const page = await app.firstWindow()
  return {
    app,
    page,
    userData,
    async close() {
      // the main process exits: app.close() closes the window, whose unsaved changes would
      // ask first (desktop-electron.md, Unsaved changes on close)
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
