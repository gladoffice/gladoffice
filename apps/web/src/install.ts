// SPDX-License-Identifier: Apache-2.0
// Installing the web app (docs/spec/shell.md, Install): whether the shell offers it,
// and which browser's steps come first. Pure, so the shell and the tests share it.

export type Browser =
  'chrome' | 'edge' | 'opera' | 'brave' | 'samsung' | 'firefox' | 'safari' | 'other'
export type System = 'windows' | 'macos' | 'linux' | 'chromeos' | 'android' | 'ios' | 'other'

/** One set of install steps; the guide shows the reader's first, the rest in a disclosure. */
export type Guide =
  | 'chrome'
  | 'edge'
  | 'chromium'
  | 'android'
  | 'firefoxAndroid'
  | 'safariMac'
  | 'ios'
  | 'firefoxWindows'
  | 'firefox'

/** The Install dialog's address (docs/spec/shell.md, Install › Address). */
export const INSTALL_ROUTE = '#/install'

/** Whether a raw hash names the Install dialog. */
export const isInstallRoute = (hash: string): boolean => /^#\/?install\/?$/.test(hash)

/** every guide, in the order "Other browsers" lists them */
export const guides: readonly Guide[] = [
  'chrome',
  'edge',
  'chromium',
  'safariMac',
  'ios',
  'android',
  'firefoxAndroid',
  'firefoxWindows',
  'firefox',
]

interface UserAgentData {
  brands?: readonly { brand: string }[]
  platform?: string
  mobile?: boolean
}

interface NavigatorLike {
  userAgent: string
  userAgentData?: UserAgentData
  maxTouchPoints?: number
  standalone?: boolean
  brave?: unknown
}

/** The browser and the system, from client hints where the browser gives them, else the UA. */
export function detectPlatform(nav: NavigatorLike): { browser: Browser; system: System } {
  const ua = nav.userAgent
  const hints = nav.userAgentData
  const brands = (hints?.brands ?? []).map(({ brand }) => brand)
  const has = (name: string) => brands.some((brand) => brand.includes(name))
  let browser: Browser
  if (nav.brave || has('Brave')) browser = 'brave'
  else if (has('Edge') || /\bEdg(e|A|iOS)?\//.test(ua)) browser = 'edge'
  else if (has('Opera') || /\bOPR\/|\bOPT\//.test(ua)) browser = 'opera'
  else if (has('Samsung') || /SamsungBrowser\//.test(ua)) browser = 'samsung'
  else if (/\b(Firefox|FxiOS)\//.test(ua)) browser = 'firefox'
  else if (has('Chrome') || has('Chromium') || /\b(Chrome|Chromium|CriOS)\//.test(ua))
    browser = 'chrome'
  else if (/\bVersion\/[\d.]+.*Safari\//.test(ua)) browser = 'safari'
  else browser = 'other'

  const named = (hints?.platform ?? '').toLowerCase()
  // the client hint names the system where the browser gives it; else the user agent
  const hinted: Record<string, System> = {
    android: 'android',
    macos: 'macos',
    windows: 'windows',
    'chrome os': 'chromeos',
    chromeos: 'chromeos',
    linux: 'linux',
  }
  let system: System
  if (Object.hasOwn(hinted, named)) system = hinted[named]!
  else if (/Android/.test(ua)) system = 'android'
  else if (/iPhone|iPad|iPod/.test(ua)) system = 'ios'
  // iPadOS asks for desktop pages and reports itself as a Mac with a touch screen
  else if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) system = 'ios'
  else if (/Macintosh|Mac OS X/.test(ua)) system = 'macos'
  else if (/Windows/.test(ua)) system = 'windows'
  else if (/CrOS/.test(ua)) system = 'chromeos'
  else if (/Linux/.test(ua)) system = 'linux'
  else system = 'other'
  return { browser, system }
}

/** The steps that match this browser on this system. */
export function guideFor({ browser, system }: { browser: Browser; system: System }): Guide {
  // every iOS browser adds to the Home Screen through the share sheet
  if (system === 'ios') return 'ios'
  if (system === 'android') return browser === 'firefox' ? 'firefoxAndroid' : 'android'
  if (browser === 'firefox') return system === 'windows' ? 'firefoxWindows' : 'firefox'
  if (browser === 'safari') return 'safariMac'
  if (browser === 'chrome') return 'chrome'
  if (browser === 'edge') return 'edge'
  return 'chromium'
}

/** The reader's steps first, then the rest. */
export function guideOrder(first: Guide): Guide[] {
  return [first, ...guides.filter((guide) => guide !== first)]
}

/** Whether the page already runs as an installed app. */
export function isStandalone(
  matches: (query: string) => boolean,
  nav: Pick<NavigatorLike, 'standalone'>,
): boolean {
  return (
    nav.standalone === true ||
    matches('(display-mode: standalone)') ||
    matches('(display-mode: window-controls-overlay)') ||
    matches('(display-mode: minimal-ui)') ||
    matches('(display-mode: fullscreen)')
  )
}

interface InstallSituation {
  /** the desktop or mobile app shell (`platform.app`) */
  app: string | undefined
  /** running installed already */
  standalone: boolean
}

/** Running in a browser tab, neither installed nor in the desktop or mobile app. */
export function installEntryVisible({ app, standalone }: InstallSituation): boolean {
  return !app && !standalone
}

/**
 * The installed web app with the full offline choice resumes its download while idle
 * (docs/spec/shell.md, Install); the desktop and mobile apps carry their files.
 */
export function resumesFullDownload({
  app,
  standalone,
  mode,
}: InstallSituation & { mode: string | undefined }): boolean {
  return !app && standalone && mode === 'full'
}

/**
 * Safari removes a site's storage, recovery copies included, after seven days without a
 * visit unless the app is installed (docs/spec/quality.md, Data safety, Limits).
 */
export function copiesExpire({
  app,
  standalone,
  browser,
}: InstallSituation & { browser: Browser }): boolean {
  return installEntryVisible({ app, standalone }) && browser === 'safari'
}

/**
 * The one-time hint on Home: as the entry, unless dismissed, and never where the
 * browser cannot install (desktop Firefox outside Windows) unless it offered a prompt.
 */
export function installHintVisible(
  situation: InstallSituation & { dismissed: boolean; guide: Guide; prompt: boolean },
): boolean {
  if (!installEntryVisible(situation) || situation.dismissed) return false
  return situation.prompt || situation.guide !== 'firefox'
}
