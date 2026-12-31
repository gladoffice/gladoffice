// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchCheck } from './launch-check.mjs'

/** a stand-in app: a shell script doing what the packaged app would */
function fakeApp(t, body) {
  const folder = mkdtempSync(join(tmpdir(), 'gladoffice-fake-app-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'gladoffice')
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

test('a packaged app passes once its page has stored the region the addon gave', async (t) => {
  const app = fakeApp(
    t,
    [
      // no display reaches the app (an empty WAYLAND_DISPLAY would mean `wayland-0`) and no
      // session bus, and the locale names a country
      'test -z "$DISPLAY$XDG_SESSION_TYPE" && test "$WAYLAND_DISPLAY" = gladoffice-check-none || exit 3',
      'test "$DBUS_SESSION_BUS_ADDRESS" = unix:path=/nonexistent || exit 5',
      'test "$LC_ALL" = en_US.UTF-8 || exit 4',
      'mkdir -p "$GLADOFFICE_USER_DATA/Local Storage/leveldb"',
      'sleep 1',
      'printf "META:app://gladoffice gladoffice.desktop.systemRegion" > "$GLADOFFICE_USER_DATA/Local Storage/leveldb/000003.log"',
      'sleep 30',
    ].join('\n'),
  )
  await launchCheck(app, { timeoutMs: 10_000 })
})

test("a Flatpak's launcher gets its own arguments first and keeps the session bus", async (t) => {
  const app = fakeApp(
    t,
    [
      'test "$1 $2 $3" = "run com.example.App --ozone-platform=headless" || exit 3',
      'test "$DBUS_SESSION_BUS_ADDRESS" != unix:path=/nonexistent || exit 5',
      'mkdir -p "$GLADOFFICE_USER_DATA/Local Storage/leveldb"',
      'printf gladoffice.desktop.systemRegion > "$GLADOFFICE_USER_DATA/Local Storage/leveldb/000003.log"',
      'sleep 30',
    ].join('\n'),
  )
  await launchCheck(app, { timeoutMs: 10_000, before: ['run', 'com.example.App'], ownBus: true })
})

test('a packaged app that ends before its page runs fails with what it said', async (t) => {
  const app = fakeApp(
    t,
    'echo "GladOffice could not start: cannot open shared object file" >&2\nexit 1',
  )
  await assert.rejects(launchCheck(app, { timeoutMs: 10_000 }), /ended \(1\)[^]*could not start/)
})

test('a packaged app that runs without a page fails at the time limit', async (t) => {
  const app = fakeApp(t, 'sleep 30')
  await assert.rejects(launchCheck(app, { timeoutMs: 1500 }), /no page within 1500 ms/)
})

test("the time limit ends the app's children too, and an app that cannot start fails", async (t) => {
  // a child holding the inherited pipes kept the check waiting after the app was killed
  const app = fakeApp(t, 'sleep 30 &\nsleep 30')
  const started = Date.now()
  await assert.rejects(launchCheck(app, { timeoutMs: 1000 }), /no page within 1000 ms/)
  // Hang guard: a child left holding the pipes keeps the check waiting the 30 s of its sleep
  assert.ok(Date.now() - started < 10_000)
  await assert.rejects(
    launchCheck(join(tmpdir(), 'no-such-gladoffice'), { timeoutMs: 5000 }),
    /did not start/,
  )
})
