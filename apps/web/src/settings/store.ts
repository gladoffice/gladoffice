// SPDX-License-Identifier: Apache-2.0
/**
 * Writing the Settings dialog's choices (docs/spec/shell.md, Settings), loaded with the
 * dialog: each choice applies at once and is stored only when it differs from the default;
 * with blocked storage it lasts for the visit. Home and the top bar read the Home choices
 * from `ui` (lib/ui.svelte.ts), the clicks read theirs from storage (middle-click.ts).
 */
import { readLocalPref, removeLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { MOTION_KEY, markMotionLevel, motionChoice } from '@gladoffice/platform/motion-level'
import { homeKey, ui } from '../lib/ui.svelte'
import { homeLayoutKey } from '../home-layout'
import { MIDDLE_CLICK_KEY } from '../middle-click'
import { ASK_NOTE_KEY } from '../git-folder/prefs'

type SettingName = 'middleClickInBrowser' | 'homeHeading' | 'homeDescriptions' | 'askNoteOnSave'

/** each choice's key, the value stored while it is not the default, and its default */
const stored: Record<SettingName, [key: string, value: string, byDefault: boolean]> = {
  middleClickInBrowser: [MIDDLE_CLICK_KEY, 'browser', false],
  homeHeading: [homeKey('heading'), 'hidden', true],
  homeDescriptions: [homeKey('descriptions'), 'hidden', true],
  // git folders (docs/spec/git-folder.md, Save with note)
  askNoteOnSave: [ASK_NOTE_KEY, 'on', false],
}

/** Changes a choice for now and, where storage allows, for later visits. */
export function setSetting(name: SettingName, on: boolean): void {
  if (name === 'homeHeading' || name === 'homeDescriptions') ui[name] = on
  const [key, value, byDefault] = stored[name]
  if (on === byDefault) removeLocalPref(key)
  else writeLocalPref(key, value)
}

/** The stored Home layout as it is, for Undo (Settings › Home). */
export const storedHomeLayout = (): string | null => readLocalPref(homeLayoutKey)

/** Puts back a stored Home layout, none being the default layout of a first visit, and shows it. */
export function putHomeLayout(layout: string | null): void {
  if (layout === null) removeLocalPref(homeLayoutKey)
  else writeLocalPref(homeLayoutKey, layout)
  ui.homeLayout++
}

/** the player's motion levels, `system` storing nothing (motion/principles.md, 1.5) */
export const MOTION_LEVELS = ['system', 'full', 'reduced', 'off'] as const
export type MotionChoice = (typeof MOTION_LEVELS)[number]

/** The Motion choice as the player reads it (`motionLevel()`, @gladoffice/platform/local-pref). */
export const readMotion = (): MotionChoice => motionChoice()

/**
 * Stores a Motion choice; Follow the system removes it. The choice holds for this visit
 * even where storage refuses it; the player and the icons read it each time.
 */
export function writeMotion(choice: MotionChoice): void {
  if (choice === 'system') removeLocalPref(MOTION_KEY)
  else writeLocalPref(MOTION_KEY, choice)
  markMotionLevel(choice)
}
