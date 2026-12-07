// SPDX-License-Identifier: Apache-2.0
// The viewer's Motion setting (docs/spec/motion.md, 1.5; docs/spec/shell.md, Icon hover motion).
// Apart from local-pref, which is in the `svelte` chunk every opening loads: only the shell, its
// Settings and the artboard's player read it, and Audio's first open has no room for it
// (apps/web/config/shared-helpers.ts, platformBasics).
import { readLocalPref } from './local-pref'

/** where the app keeps the viewer's Motion setting (docs/spec/motion.md, 1.5) */
export const MOTION_KEY = 'gladoffice.ui.motion'

/** the stored Motion setting, or null when the system decides (none, unknown or blocked) */
export function storedMotion(): 'full' | 'reduced' | 'off' | null {
  const set = readLocalPref(MOTION_KEY)
  return set === 'full' || set === 'reduced' || set === 'off' ? set : null
}

/** how much motion plays: everything, reduced (short fades), or none (final states) */
export type MotionLevel = 'full' | 'reduced' | 'off'

/** the Motion setting: a level, or following the system's preference */
export type MotionChoice = 'system' | MotionLevel

/** the Motion choice made in this page, which outlasts storage that refused it */
let chosenMotion: MotionChoice | undefined

/** The Motion choice: this page's, else the stored setting, else following the system. */
export const motionChoice = (): MotionChoice => chosenMotion ?? storedMotion() ?? 'system'

/**
 * The motion level here: the app's Motion setting (`full`, `reduced`, `off`), else the
 * system's `prefers-reduced-motion`.
 */
export function motionLevel(): MotionLevel {
  if (chosenMotion === undefined) {
    const shell = shellMotionLevel()
    if (shell) return shell
  }
  const set = motionChoice()
  if (set !== 'system') return set
  if (typeof matchMedia !== 'function') return 'full'
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'
}

/**
 * In an editor's frame, the shell's marked level (same origin), which holds a Motion choice
 * made in the shell that storage refused; none in the shell itself or a foreign frame.
 */
function shellMotionLevel(): MotionLevel | undefined {
  try {
    if (!globalThis.top || globalThis.top === globalThis.self) return undefined
    const level = globalThis.top.document.documentElement.dataset.motion
    return level === 'full' || level === 'reduced' || level === 'off' ? level : undefined
  } catch {
    return undefined
  }
}

/** fired on the window whenever the page marks its motion level again (markMotionLevel) */
export const MOTION_CHANGE = 'motion-level-change'

/**
 * Marks the page with its motion level, `<html data-motion>`, for the CSS that plays only at
 * full motion (packages/ui/src/icon-motion.css; docs/spec/shell.md, Icon hover motion).
 * `choice` is a Motion choice made here, which lasts for the visit; null forgets it, when the
 * stored setting changed under the page (another page, an import).
 */
export function markMotionLevel(choice?: MotionChoice | null): void {
  if (choice !== undefined) chosenMotion = choice ?? undefined
  const root = globalThis.document?.documentElement
  if (root) root.dataset.motion = motionLevel()
  if (typeof Event === 'function') globalThis.dispatchEvent?.(new Event(MOTION_CHANGE))
}

/**
 * Marks the motion level now and again whenever it changes: the system's preference, or the
 * Motion setting in another page of this origin.
 */
export function followMotionLevel(): void {
  markMotionLevel()
  if (typeof matchMedia === 'function')
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () =>
      markMotionLevel(),
    )
  globalThis.addEventListener?.('storage', (event: StorageEvent) => {
    if (event.key === MOTION_KEY || event.key === null) markMotionLevel(null)
  })
}
