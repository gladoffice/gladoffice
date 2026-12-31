// SPDX-License-Identifier: Apache-2.0
// Starts a packaged app and waits until its page has run and talked to the addon: the page
// stores the system's region, which it asks the addon for, once its window has loaded. A
// package whose addon was not where the main process looked opened no window (2026-12-11);
// the E2E projects run the development layout and could not see it. Linux, with no display:
// never a window on the screen of the person at the machine. A packaged app quits when
// started with debugging switches (electron/main.ts), so Playwright cannot drive it.
//
//   node scripts/launch-check.mjs <unpacked app folder | installed app>
//   node scripts/launch-check.mjs --flatpak <app id>    under dbus-run-session only
//
// package.mjs checks electron-builder's unpacked folder; the release workflow checks the
// installed .deb (/usr/bin/gladoffice), whose sandbox helper the package has set up, and the
// AppImage, whose AppRun turns the sandbox off itself where user namespaces are restricted; the
// Desktop suite the macOS app's executable, in the runner's own session.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** the page's own key, written after `system_region` answered (packages/platform/src/region.ts) */
const MARK = 'gladoffice.desktop.systemRegion'

function pageRan(userData) {
  const folder = join(userData, 'Local Storage', 'leveldb')
  if (!existsSync(folder)) return false
  return readdirSync(folder)
    .filter((name) => name.endsWith('.log') || name.endsWith('.ldb'))
    .some((name) => readFileSync(join(folder, name)).includes(MARK))
}

/**
 * Resolves when the app's page has run; rejects with what the app said when it does not.
 * `before`: the executable's own arguments, ahead of the app's.
 */
export function launchCheck(
  executable,
  { timeoutMs = 60_000, before = [], args = [], ownBus = false } = {},
) {
  const userData = mkdtempSync(join(tmpdir(), 'gladoffice-launch-'))
  // a locale without a country (C.UTF-8, a CI default) gives no region, so the page would
  // store none
  const env = { ...process.env, GLADOFFICE_USER_DATA: userData, LC_ALL: 'en_US.UTF-8' }
  delete env.DISPLAY
  // without a name GTK takes `wayland-0`, the desktop of the person at the machine
  env.WAYLAND_DISPLAY = 'gladoffice-check-none'
  delete env.XDG_SESSION_TYPE
  // the shortcut portal would ask about the quick bar's shortcut on that desktop
  if (!ownBus) env.DBUS_SESSION_BUS_ADDRESS = 'unix:path=/nonexistent'
  const child = spawn(
    executable,
    [...before, '--ozone-platform=headless', '--use-angle=swiftshader', ...args],
    // its own process group, so the time limit ends the app's own children too, whose
    // inherited pipes would otherwise keep this check waiting
    { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  )
  let said = ''
  const hear = (chunk) => (said = (said + chunk).slice(-4000))
  child.stdout.on('data', hear)
  child.stderr.on('data', hear)
  const killGroup = () => {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // already gone, or never started
    }
  }
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearInterval(poll)
      clearTimeout(limit)
      child.removeAllListeners('close')
      killGroup()
      child.stdout.destroy()
      child.stderr.destroy()
      rmSync(userData, { recursive: true, force: true })
      if (error) reject(new Error(`${error}\n${said}`))
      else resolve()
    }
    const poll = setInterval(() => pageRan(userData) && finish(), 500)
    const limit = setTimeout(() => finish(`no page within ${timeoutMs} ms`), timeoutMs)
    child.on('error', (error) => finish(`the app did not start (${error.message})`))
    // `exit` can come before the app's last words are read, `close` only once its children are gone too
    child.on('exit', killGroup)
    child.on('close', (code, signal) =>
      finish(`the app ended (${code ?? signal}) before its page ran`),
    )
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const flatpak = process.argv[2] === '--flatpak'
  const target = process.argv[flatpak ? 3 : 2]
  if (!target) {
    console.error(
      'Usage: node scripts/launch-check.mjs <unpacked app folder | installed app> | --flatpak <app id>',
    )
    process.exit(2)
  }
  const unpacked = !flatpak && statSync(target).isDirectory()
  // the unpacked folder's chrome-sandbox is not setuid root, as only an installed package's
  // is, and a builder that refuses unprivileged user namespaces would stop Chromium before the
  // app runs: this check is about the layout, the installed package's check about the sandbox
  const check = flatpak
    ? // zypak starts the app's processes through Flatpak's portal on the session bus
      launchCheck('flatpak', { before: ['run', target], ownBus: true })
    : launchCheck(unpacked ? join(target, 'gladoffice') : target, {
        args: unpacked ? ['--no-sandbox'] : [],
      })
  await check.then(
    () => console.log(`ok   ${target}: the window's page ran and reached the addon`),
    (error) => {
      console.error(`FAIL ${target}: ${error.message}`)
      process.exitCode = 1
    },
  )
}
