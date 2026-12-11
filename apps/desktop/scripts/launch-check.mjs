// SPDX-License-Identifier: Apache-2.0
// The installed desktop app starts (docs/testing/ci.md, Release gate): runs it on the X display
// DISPLAY names (an Xvfb's), waits until X lists its window and stops it. A packaged app quits
// when started with debugging switches (electron/main.ts), so Playwright cannot drive it: this
// check watches it from outside, and the `electron` E2E project drives the development build.
//
//   node scripts/launch-check.mjs <app binary> [argument…]
//
// Needs xwininfo (x11-utils). Exits 1 when the app exits or shows no window within 90 s.
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

/** Whether `xwininfo -root -tree` lists a window of the app's WM_CLASS bigger than 100 × 100. */
export function listsAppWindow(tree) {
  // the WM_CLASS instance is the desktop file's name (package.json desktopName); Electron's
  // 10 × 10 group leader carries it too
  return [...tree.matchAll(/\("gladoffice" "[^"]*"\)\s+(\d+)x(\d+)/g)].some(
    ([, width, height]) => Number(width) > 100 && Number(height) > 100,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [binary, ...args] = process.argv.slice(2)
  if (!binary || !process.env.DISPLAY) {
    console.error('Usage: DISPLAY=:99 node scripts/launch-check.mjs <app binary> [argument…]')
    process.exit(2)
  }
  // X11 always: Electron picks Wayland by itself when a session has one, which would put the
  // window on that desktop instead of DISPLAY's
  const env = { ...process.env }
  delete env.WAYLAND_DISPLAY
  delete env.XDG_SESSION_TYPE
  const app = spawn(binary, ['--ozone-platform=x11', ...args], { stdio: 'inherit', env })
  let exited = null
  app.once('exit', (code, signal) => (exited = signal ?? code))
  let shown = false
  for (let second = 0; second < 90 && exited === null && !shown; second++) {
    await sleep(1000)
    const tree = spawnSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' })
    if (tree.error) throw tree.error
    shown = listsAppWindow(tree.stdout)
  }
  const failure = exited === null ? 'showed no window' : `exited (${exited})`
  if (exited === null) {
    app.kill('SIGTERM')
    for (let wait = 0; wait < 20 && exited === null; wait++) await sleep(500)
    if (exited === null) app.kill('SIGKILL')
  }
  if (shown) console.log(`ok   ${binary} started and showed its window`)
  else console.error(`FAIL ${binary} ${failure}`)
  process.exitCode = shown ? 0 : 1
}
