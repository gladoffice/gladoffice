// SPDX-License-Identifier: Apache-2.0
// The install state the shell's entries read (docs/spec/shell.md, Install). The guide's
// own code loads only when it first opens.
import { platform } from '@gladoffice/platform'
import {
  copiesExpire,
  detectPlatform,
  guideFor,
  INSTALL_ROUTE,
  installHintVisible,
  isInstallRoute,
  isStandalone,
  type Browser,
  type Guide,
} from '../install'
import { hashOverlay } from './hash-overlay'

/** Chromium's `beforeinstallprompt` event: not in the DOM typings. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const standalone = () =>
  isStandalone(
    (query) => matchMedia(query).matches,
    navigator as Navigator & { standalone?: boolean },
  )

export const install = $state<{
  /** the browser's install prompt, kept until used */
  prompt: InstallPromptEvent | undefined
  installed: boolean
  /** the guide dialog is open */
  open: boolean
  /** Safari outside the installed app: recovery copies last 7 days without a visit */
  copiesExpire: boolean
}>({ prompt: undefined, installed: false, open: false, copiesExpire: false })

let guide: Guide = 'chromium'
let browser: Browser = 'other'
const updateCopiesExpire = () => {
  install.copiesExpire = copiesExpire({ app: platform.app, standalone: install.installed, browser })
}

/** Start listening as early as possible: Chromium fires the prompt event once, soon after load. */
export function watchInstall(): void {
  // the desktop and mobile apps are installed already: no prompt, no install state
  if (platform.app) return
  install.installed = standalone()
  const detected = detectPlatform(navigator)
  guide = guideFor(detected)
  browser = detected.browser
  updateCopiesExpire()
  window.addEventListener('beforeinstallprompt', (event) => {
    // keep the browser's own banner away; the shell offers the prompt on request
    event.preventDefault()
    install.prompt = event as InstallPromptEvent
  })
  window.addEventListener('appinstalled', () => {
    install.installed = true
    install.prompt = undefined
    updateCopiesExpire()
  })
}

/**
 * The About and palette entry: Install in a browser tab, Offline use in the installed
 * app (its full or light choice), none in the desktop or mobile app.
 */
export const installEntry = (): boolean => !platform.app

/** The desktop app's entry in the same places: Updates and storage (docs/spec/desktop.md). */
export const appUpdatesEntry = (): boolean => platform.app === 'desktop'

export const installHintShown = (): boolean =>
  installHintVisible({
    app: platform.app,
    standalone: install.installed,
    dismissed: false,
    guide,
    prompt: Boolean(install.prompt),
  })

/** Ask the browser to install; true when the reader accepted. */
export async function promptInstall(): Promise<boolean> {
  const prompt = install.prompt
  if (!prompt) return false
  // a prompt event can be used once
  install.prompt = undefined
  await prompt.prompt()
  const { outcome } = await prompt.userChoice
  return outcome === 'accepted'
}

const address = hashOverlay(isInstallRoute)

/**
 * An entry opened the dialog (About, Home's hint, the palette): over whatever is in front,
 * with `#/install` in the address and a history entry of its own (shell.md, Install › Address).
 */
export function openInstall(): void {
  install.open = true
  address.pushed(INSTALL_ROUTE)
}

/** The dialog closed: back to the address it was opened over (Home's when opened by address). */
export function installClosed(): void {
  install.open = false
  address.closed()
}

/**
 * A raw hash on load, Back, Forward or an edited address: true when it names the dialog, which
 * then shows over Home; any other address closes it.
 */
export function followInstallRoute(hash: string): boolean {
  if (isInstallRoute(hash)) {
    if (!install.open) address.followed('#/home')
    install.open = true
    return true
  }
  if (install.open) {
    install.open = false
    address.left()
  }
  return false
}
