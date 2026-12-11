// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import test from 'node:test'
import { listsAppWindow } from './launch-check.mjs'

// xwininfo -root -tree lines: id, title, (instance class) from WM_CLASS, then the geometry
const tree = (...lines) =>
  `xwininfo: Window id: 0x3a7 (the root window) (has no name)\n\n  Root window id: 0x3a7 (the root window) (has no name)\n     ${lines.length} children:\n${lines.map((line) => `     ${line}\n`).join('')}`

test('the installed app counts as started once X lists its window', () => {
  // as the step-8 .deb showed it under Xvfb (2026-12-11): the window and Electron's 10x10
  // group leader, both of the desktop file's name (package.json desktopName)
  const window =
    '0x200002 "GladOffice: Free online & offline office suite + AI": ("gladoffice" "gladoffice")  1280x820+80+40  +80+40'
  const leader = '0x400001 "gladoffice": ("gladoffice" "Gladoffice")  10x10+10+10  +10+10'
  const clipboard = '0x200000 "Chromium clipboard": ()  10x10+-100+-100  +-100+-100'
  assert.equal(listsAppWindow(tree(window, leader, clipboard)), true)
  // the leader alone is no window yet
  assert.equal(listsAppWindow(tree(leader, clipboard)), false)
  assert.equal(listsAppWindow(tree('0x200001 "openbox": ("openbox" "Openbox")  1x1+0+0')), false)
  assert.equal(listsAppWindow(''), false)
})
