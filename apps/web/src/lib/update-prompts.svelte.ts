// SPDX-License-Identifier: Apache-2.0
// When the desktop app's two update questions show (docs/spec/desktop-electron.md, First run
// and Ask me); their dialogs load on use. The update code itself loads only in the desktop
// app, so the web app's first open does not carry it (quality.md, Budgets): the desktop's
// startup (desktop-startup.ts) sets these from there.
import { workspace } from './workspace.svelte'

export const updatePrompts = $state<{
  /** the first-run question waits to be asked in this run */
  firstRun: boolean
  /** the version an Ask me check found */
  ready: string | undefined
}>({ firstRun: false, ready: undefined })

export const firstRunDue = () => updatePrompts.firstRun && workspace.active === 'home'
