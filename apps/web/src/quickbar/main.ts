// SPDX-License-Identifier: Apache-2.0
// The desktop app's quick bar page (quickbar.html; docs/spec/desktop.md, Quick bar and file
// manager menus). It converts in this page, with the editors in hidden hosts, as Batch convert
// does in the shell.
import '@gladoffice/platform/trusted-types-default'
// next, before any request: the page's connect-src (architecture.md, Connections narrowed at startup)
import '../connect-meta'
// next, before any editor module: zod must not probe for code from strings
import '../zod-jitless'
import { mount } from 'svelte'
import { pageRunner } from '@gladoffice/office-convert/frame'
import { readLocalPref } from '@gladoffice/platform/local-pref'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/form-controls.css'
import { setLanguage } from '../i18n/runtime.svelte'
import { applyDocumentLanguage, resolveLanguage } from '../language'
import { setTheme } from '../protocol'
import { THEME_KEY } from '../settings/stored-keys'
import { quickBarBridge } from './bridge'
import QuickBar from './QuickBar.svelte'

// the editors' converter runner, owned by the page before a hidden editor imports it
pageRunner()

/** the app's theme and language, read again each time the bar shows (another window may have changed them) */
async function follow(): Promise<void> {
  setTheme(readLocalPref(THEME_KEY) ?? 'system')
  applyDocumentLanguage(await setLanguage(resolveLanguage()))
}

const bridge = quickBarBridge()
// opened outside the desktop app: Batch convert is the web's way
if (!bridge) location.replace('./#/convert')
else {
  await follow()
  mount(QuickBar, {
    target: document.getElementById('quickbar')!,
    props: { bridge, onShown: follow },
  })
}
