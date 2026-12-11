// SPDX-License-Identifier: Apache-2.0
// Starts a packaged app (electron-builder's unpacked folder, the layout the AppImage and the
// .deb carry) and waits until its page has run and talked to the addon: the page stores the
// system's region, which it asks the addon for, once its window has loaded. A package whose
// addon was not where the main process looked opened no window (2026-12-11); the E2E projects
// run the development layout and could not see it. Linux, with no display: never a window on
// the screen of the person at the machine.
//
//   node scripts/launch-check.mjs <unpacked app folder>
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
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

/** Resolves when the app's page has run; rejects with what the app said when it does not. */
export function launchCheck(executable, { timeoutMs = 60_000 } = {}) {
  const userData = mkdtempSync(join(tmpdir(), 'gladoffice-launch-'))
  const env = { ...process.env, GLADOFFICE_USER_DATA: userData }
  delete env.DISPLAY
  delete env.WAYLAND_DISPLAY
  const child = spawn(executable, ['--ozone-platform=headless', '--use-angle=swiftshader'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let said = ''
  const hear = (chunk) => (said = (said + chunk).slice(-4000))
  child.stdout.on('data', hear)
  child.stderr.on('data', hear)
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearInterval(poll)
      clearTimeout(limit)
      child.removeAllListeners('exit')
      child.kill('SIGKILL')
      rmSync(userData, { recursive: true, force: true })
      if (error) reject(new Error(`${error}\n${said}`))
      else resolve()
    }
    const poll = setInterval(() => pageRan(userData) && finish(), 500)
    const limit = setTimeout(() => finish(`no page within ${timeoutMs} ms`), timeoutMs)
    child.on('exit', (code, signal) =>
      finish(`the app ended (${code ?? signal}) before its page ran`),
    )
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder] = process.argv.slice(2)
  if (!folder) {
    console.error('Usage: node scripts/launch-check.mjs <unpacked app folder>')
    process.exit(2)
  }
  await launchCheck(join(folder, 'gladoffice')).then(
    () => console.log(`ok   ${folder}: the window's page ran and reached the addon`),
    (error) => {
      console.error(`FAIL ${folder}: ${error.message}`)
      process.exitCode = 1
    },
  )
}
