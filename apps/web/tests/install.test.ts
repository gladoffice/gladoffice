// SPDX-License-Identifier: Apache-2.0
// Installing the web app (docs/spec/shell.md, Install).
import { describe, expect, it } from 'vitest'
import {
  copiesExpire,
  detectPlatform,
  guideFor,
  guideOrder,
  guides,
  installEntryVisible,
  installHintKey,
  installHintVisible,
  isStandalone,
  readHintDismissed,
  writeHintDismissed,
} from '../src/install'

const ua = {
  chromeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  edgeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
  operaMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 OPR/125.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0',
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:144.0) Gecko/20100101 Firefox/144.0',
  firefoxMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:144.0) Gecko/20100101 Firefox/144.0',
  firefoxAndroid: 'Mozilla/5.0 (Android 15; Mobile; rv:144.0) Gecko/144.0 Firefox/144.0',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.0.0 Mobile/15E148 Safari/604.1',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
  samsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  chromeOs:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
}

const chromium = (brand: string, platform: string, userAgent = ua.chromeWin) => ({
  userAgent,
  userAgentData: {
    brands: [{ brand: 'Not)A;Brand' }, { brand: 'Chromium' }, { brand }],
    platform,
  },
})

describe('install detection', () => {
  it('detects the browser and system from client hints, else the user agent', () => {
    expect(detectPlatform(chromium('Google Chrome', 'Windows'))).toEqual({
      browser: 'chrome',
      system: 'windows',
    })
    expect(detectPlatform(chromium('Microsoft Edge', 'macOS'))).toEqual({
      browser: 'edge',
      system: 'macos',
    })
    // Brave names itself only in its brands (and navigator.brave), never in the UA
    expect(detectPlatform(chromium('Brave', 'Linux')).browser).toBe('brave')
    expect(detectPlatform({ userAgent: ua.chromeWin, brave: {} }).browser).toBe('brave')
    expect(detectPlatform({ userAgent: ua.edgeWin })).toEqual({
      browser: 'edge',
      system: 'windows',
    })
    expect(detectPlatform({ userAgent: ua.operaMac })).toEqual({
      browser: 'opera',
      system: 'macos',
    })
    expect(detectPlatform({ userAgent: ua.firefoxLinux })).toEqual({
      browser: 'firefox',
      system: 'linux',
    })
    expect(detectPlatform({ userAgent: ua.safariMac })).toEqual({
      browser: 'safari',
      system: 'macos',
    })
    expect(detectPlatform({ userAgent: ua.chromeIphone })).toEqual({
      browser: 'chrome',
      system: 'ios',
    })
    expect(detectPlatform({ userAgent: ua.samsung })).toEqual({
      browser: 'samsung',
      system: 'android',
    })
    expect(detectPlatform({ userAgent: ua.chromeOs })).toEqual({
      browser: 'chrome',
      system: 'chromeos',
    })
    expect(detectPlatform({ userAgent: 'curl/8.0' })).toEqual({ browser: 'other', system: 'other' })
  })

  it('an iPad asking for the desktop page gets the iOS steps', () => {
    const ipad = detectPlatform({ userAgent: ua.safariMac, maxTouchPoints: 5 })
    expect(ipad).toEqual({ browser: 'safari', system: 'ios' })
    expect(guideFor(ipad)).toBe('ios')
    expect(guideFor(detectPlatform({ userAgent: ua.safariMac, maxTouchPoints: 0 }))).toBe(
      'safariMac',
    )
  })

  it('each browser and system gets its own steps first', () => {
    const guide = (userAgent: string) => guideFor(detectPlatform({ userAgent }))
    expect(guide(ua.chromeWin)).toBe('chrome')
    expect(guide(ua.chromeOs)).toBe('chrome')
    expect(guide(ua.edgeWin)).toBe('edge')
    expect(guide(ua.operaMac)).toBe('chromium')
    expect(guide(ua.safariMac)).toBe('safariMac')
    expect(guide(ua.safariIphone)).toBe('ios')
    expect(guide(ua.chromeIphone)).toBe('ios')
    expect(guide(ua.chromeAndroid)).toBe('android')
    expect(guide(ua.samsung)).toBe('android')
    expect(guide(ua.firefoxAndroid)).toBe('firefoxAndroid')
    expect(guide(ua.firefoxWin)).toBe('firefoxWindows')
    expect(guide(ua.firefoxMac)).toBe('firefox')
    expect(guide(ua.firefoxLinux)).toBe('firefox')
    expect(guideFor(detectPlatform(chromium('Brave', 'Windows')))).toBe('chromium')

    // the reader's steps first, then every other guide once
    const order = guideOrder('safariMac')
    expect(order[0]).toBe('safariMac')
    expect([...order].sort()).toEqual([...guides].sort())
  })
})

describe('install entry and hint', () => {
  it('an installed app or the desktop app shows no install entry', () => {
    const none = () => false
    expect(isStandalone(none, {})).toBe(false)
    expect(isStandalone((query) => query === '(display-mode: standalone)', {})).toBe(true)
    expect(isStandalone((query) => query === '(display-mode: window-controls-overlay)', {})).toBe(
      true,
    )
    expect(isStandalone(none, { standalone: true })).toBe(true)

    expect(installEntryVisible({ app: undefined, standalone: false })).toBe(true)
    expect(installEntryVisible({ app: undefined, standalone: true })).toBe(false)
    expect(installEntryVisible({ app: 'desktop', standalone: false })).toBe(false)
    expect(installEntryVisible({ app: 'mobile', standalone: false })).toBe(false)
  })

  it('the hint hides once dismissed and where installing is impossible', () => {
    const base = {
      app: undefined,
      standalone: false,
      dismissed: false,
      guide: 'chrome',
      prompt: false,
    } as const
    expect(installHintVisible(base)).toBe(true)
    expect(installHintVisible({ ...base, dismissed: true })).toBe(false)
    expect(installHintVisible({ ...base, standalone: true })).toBe(false)
    expect(installHintVisible({ ...base, app: 'desktop' })).toBe(false)
    expect(installHintVisible({ ...base, guide: 'firefox' })).toBe(false)
    expect(installHintVisible({ ...base, guide: 'firefox', prompt: true })).toBe(true)
    expect(installHintVisible({ ...base, guide: 'firefoxWindows' })).toBe(true)
  })

  it('only Safari outside the installed app keeps copies for 7 days', () => {
    const browser = (userAgent: string) => detectPlatform({ userAgent }).browser
    const tab = { app: undefined, standalone: false }
    expect(copiesExpire({ ...tab, browser: browser(ua.safariMac) })).toBe(true)
    expect(copiesExpire({ ...tab, browser: browser(ua.safariIphone) })).toBe(true)
    expect(copiesExpire({ ...tab, standalone: true, browser: browser(ua.safariIphone) })).toBe(
      false,
    )
    expect(copiesExpire({ app: 'desktop', standalone: false, browser: 'safari' })).toBe(false)
    for (const other of [ua.chromeWin, ua.firefoxMac, ua.chromeIphone, ua.chromeAndroid])
      expect(copiesExpire({ ...tab, browser: browser(other) })).toBe(false)
  })

  it('the dismissal survives storage that throws', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    } as Storage
    expect(readHintDismissed(() => storage)).toBe(false)
    writeHintDismissed(() => storage)
    expect(values.get(installHintKey)).toBe('dismissed')
    expect(readHintDismissed(() => storage)).toBe(true)

    const blocked = (): Storage => {
      throw new DOMException('denied', 'SecurityError')
    }
    expect(readHintDismissed(blocked)).toBe(false)
    expect(() => writeHintDismissed(blocked)).not.toThrow()
  })
})
