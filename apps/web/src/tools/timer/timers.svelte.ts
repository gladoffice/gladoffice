// SPDX-License-Identifier: Apache-2.0
// The running countdowns and the stopwatch (docs/spec/tools.md, Timer). They outlive the tool's
// page, so that a countdown ends with its sound while the user works elsewhere in the app, and
// are kept in this browser, so that a reload loses nothing.
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import {
  addTime,
  countdown,
  hasEnded,
  newStopwatch,
  pauseOrGo,
  readCountdowns,
  readStopwatch,
  settle,
  type Countdown,
  type Stopwatch,
} from '@gladoffice/tools-core/timer'
import { notify } from '../../lib/notices.svelte'
import { readySound, ring, stopRinging } from './sound'
import { t } from './strings'

const COUNTDOWNS = 'gladoffice.tools.countdowns'
const STOPWATCH = 'gladoffice.tools.stopwatch'
const OPTIONS = 'gladoffice.tools.timerOptions'

const kept = readLocalPref(OPTIONS)?.split(',') ?? ['sound']
export const options = $state({
  sound: kept.includes('sound'),
  notification: kept.includes('notification'),
})
export function setOption(name: keyof typeof options, on: boolean): void {
  options[name] = on
  const chosen = (['sound', 'notification'] as const).filter((each) => options[each])
  writeLocalPref(OPTIONS, chosen.join(','))
  if (name === 'sound' && !on) stopRinging()
}

let list = $state.raw<readonly Countdown[]>(readCountdowns(readLocalPref(COUNTDOWNS), Date.now()))
let watch = $state.raw(readStopwatch(readLocalPref(STOPWATCH)))
let now = $state(Date.now())
let ringing = $state(false)
/** pages that show the countdowns: without one, a notice in the app tells the end */
let pages = 0

export const timers = {
  get list() {
    return list
  },
  get now() {
    return now
  },
  get ringing() {
    return ringing
  },
  get watch() {
    return watch
  },
}

export function pageOpen(): () => void {
  pages++
  return () => pages--
}

let ticking = false
let timer: ReturnType<typeof setInterval> | undefined
// fetched at once: the first countdown may start without a connection
let worker =
  typeof Worker === 'undefined'
    ? undefined
    : new Worker(new URL('./tick.worker.ts', import.meta.url), { type: 'module' })
if (worker) {
  worker.onmessage = tick
  // it could not load: the page ticks itself, late only while it is out of sight
  worker.onerror = () => {
    worker = undefined
    ticking = false
    followClock()
  }
}
/** ticks while a countdown runs */
function followClock(): void {
  const run = list.some(({ ends }) => ends !== null)
  if (run === ticking) return
  ticking = run
  if (worker) worker.postMessage(run)
  else if (run) timer = setInterval(tick, 250)
  else clearInterval(timer)
}

function change(next: readonly Countdown[]): void {
  now = Date.now()
  list = next
  writeLocalPref(COUNTDOWNS, JSON.stringify(list))
  followClock()
}

function tick(): void {
  now = Date.now()
  const next = list.map((timer) => settle(timer, now))
  if (next.every((timer, at) => timer === list[at])) return
  change(next)
  if (options.sound) {
    ring(() => (ringing = false))
    ringing = true
  }
  if (!pages) notify(() => t('over'), false, undefined, { stay: true, key: 'timer-over' })
  if (options.notification && document.hidden) tell()
}

function tell(): void {
  try {
    const shown = new Notification(t('over'), { tag: 'gladoffice-timer' })
    shown.onclick = () => {
      window.focus()
      shown.close()
    }
  } catch {
    // Android's browsers give a page no notification of its own; the sound tells the end
  }
}

/** One countdown's change; any of them ends the sound. */
function update(id: number, next: (timer: Countdown, now: number) => Countdown | undefined): void {
  stopRinging()
  const at = Date.now()
  if (options.sound) void readySound()
  change(list.flatMap((timer) => (timer.id === id ? (next(timer, at) ?? []) : [timer])))
}

export function startTimer(length: number): void {
  stopRinging()
  if (options.sound) void readySound()
  const id = Math.max(0, ...list.map((timer) => timer.id)) + 1
  // the ended ones have told their end: a new one takes their place
  change([...list.filter((timer) => !hasEnded(timer)), countdown(id, length, Date.now())])
}
export const pauseTimer = (id: number): void => update(id, pauseOrGo)
export const moreTime = (id: number, more: number): void =>
  update(id, (timer, at) => addTime(timer, more, at))
export const startOver = (id: number): void =>
  update(id, (timer, at) => countdown(id, timer.length, at))
export const removeTimer = (id: number): void => update(id, () => undefined)
export { stopRinging }

export function changeWatch(next: (watch: Stopwatch, now: number) => Stopwatch): void {
  watch = next(watch, Date.now())
  writeLocalPref(STOPWATCH, JSON.stringify(watch))
}
export const resetWatch = (): void => changeWatch(newStopwatch)

/** Asks for the browser's permission, in the press that turned the notification on. */
export async function allowNotification(): Promise<boolean> {
  const allowed = (await Notification.requestPermission()) === 'granted'
  setOption('notification', allowed)
  return allowed
}

// countdowns kept from before a reload: the next press anywhere may open the sound
followClock()
if (ticking && options.sound)
  document.addEventListener('pointerdown', () => void readySound(), { once: true })
// another tab of the app changed them
window.addEventListener('storage', ({ key }) => {
  if (key === COUNTDOWNS) {
    list = readCountdowns(readLocalPref(COUNTDOWNS), Date.now())
    followClock()
  }
  if (key === STOPWATCH) watch = readStopwatch(readLocalPref(STOPWATCH))
})
