// SPDX-License-Identifier: Apache-2.0
// The desktop app's quick bar (docs/spec/desktop.md, Quick bar and file manager menus): the
// shell's page as `?quickbar`, which main.ts hands to this module before the shell starts. It
// converts in this page, with the editors in hidden hosts, as Batch convert does in the shell.
import { mount } from 'svelte'
import { ownPageRunner } from '@gladoffice/office-convert/page-runner'
import { readLocalPref } from '@gladoffice/platform/local-pref'
import { setLanguage } from '../i18n/runtime.svelte'
import { applyDocumentLanguage, resolveLanguage } from '../language'
import { setTheme } from '../protocol'
import { THEME_KEY } from '../settings/stored-keys'
import { quickBarBridge } from './bridge'
import QuickBar from './QuickBar.svelte'

/** the app's theme and language, read again each time the bar shows (another window may have changed them) */
async function follow(): Promise<void> {
  setTheme(readLocalPref(THEME_KEY) ?? 'system')
  applyDocumentLanguage(await setLanguage(resolveLanguage()))
}

const bridge = quickBarBridge()
// opened outside the desktop app: Batch convert is the web's way
if (!bridge) location.replace('./#/convert')
else {
  // the editors' converter runner, owned by the page before a hidden editor imports it
  ownPageRunner()
  document.title = 'GladOffice quick bar'
  // the shell's first paint is not the bar's
  const target = document.createElement('div')
  document.getElementById('app')?.replaceWith(target)
  await follow()
  mount(QuickBar, { target, props: { bridge, onShown: follow } })
}
