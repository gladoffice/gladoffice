// SPDX-License-Identifier: Apache-2.0
// What the top bar needs only once a mouse is on it, loaded after the first paint with the
// middle-click chunk (config/shared-helpers.ts, middleClick), so no first open carries it: the
// icons' hover motion (docs/spec/shell.md, Icon hover motion) and the wheel over the tabs; and the
// clock of a countdown that runs on from before a reload (docs/spec/tools.md, Timer).
import { readLocalPref } from '@gladoffice/platform/local-pref'
import '@gladoffice/ui/icon-motion.css'

if (/"ends":\d/.test(readLocalPref('gladoffice.tools.countdowns') ?? ''))
  void import('./tools/timer/timers.svelte')

// px per `deltaMode` unit: pixels, lines, pages
const UNIT = [1, 16, 400]

// a full tab strip shows no scrollbar and a mouse wheel is vertical: it scrolls the tabs
// (docs/spec/shell.md, Tabs › The active tab stays in view)
document.addEventListener(
  'wheel',
  (event) => {
    if (event.ctrlKey || event.shiftKey || event.deltaX) return
    const strip = (event.target as Element).closest('.tab-strip')
    if (!strip) return
    const end = getComputedStyle(strip).direction === 'rtl' ? -1 : 1
    strip.scrollLeft += event.deltaY * UNIT[event.deltaMode]! * end
  },
  { passive: true },
)
