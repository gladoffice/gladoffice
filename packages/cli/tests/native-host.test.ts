// SPDX-License-Identifier: Apache-2.0
// The browser bridge's native host registration (docs/spec/browser-bridge.md, Native host
// registration), written into a temporary home.
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHROME_DEV_EXTENSION_ID, FIREFOX_EXTENSION_ID } from '@gladoffice/bridge-protocol'
import {
  hostLauncherPath,
  hostLauncherScript,
  hostTargets,
  installHost,
  uninstallHost,
  type Registry,
} from '../src/native-host'
import { run, tempDir } from './helpers'

const LAUNCHER = resolve(__dirname, '..', 'bin', 'gladoffice')
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf-8'))
const posix = process.platform !== 'win32'

describe('native host registration', () => {
  it.runIf(process.platform === 'linux')(
    'mcp install registers the native host for each browser',
    async () => {
      const home = tempDir()
      for (const dir of [
        '.cursor',
        '.config/google-chrome',
        '.config/BraveSoftware/Brave-Browser',
        '.mozilla',
      ])
        mkdirSync(join(home, dir), { recursive: true })
      const env = { GLADOFFICE_HOME: home }
      const r = await run(['mcp', 'install', 'cursor', '--json'], { env })
      expect(r.code, r.stdout).toBe(0)
      const host = r.json().detail.native_host
      const launcher = join(home, '.local', 'share', 'gladoffice', 'bridge-host')
      expect(host.launcher).toBe(launcher)
      const status = Object.fromEntries(host.browsers.map((b: any) => [b.browser, b.status]))
      expect(status).toEqual({
        chrome: 'installed',
        chromium: 'not_detected',
        edge: 'not_detected',
        brave: 'installed',
        firefox: 'installed',
      })

      const chrome = join(
        home,
        '.config/google-chrome/NativeMessagingHosts/com.gladoffice.bridge.json',
      )
      expect(readJson(chrome)).toEqual({
        name: 'com.gladoffice.bridge',
        description: expect.any(String),
        path: launcher,
        type: 'stdio',
        allowed_origins: [`chrome-extension://${CHROME_DEV_EXTENSION_ID}/`],
      })
      expect(
        readJson(
          join(
            home,
            '.config/BraveSoftware/Brave-Browser/NativeMessagingHosts/com.gladoffice.bridge.json',
          ),
        ).allowed_origins,
      ).toEqual([`chrome-extension://${CHROME_DEV_EXTENSION_ID}/`])
      const firefox = readJson(
        join(home, '.mozilla/native-messaging-hosts/com.gladoffice.bridge.json'),
      )
      expect(firefox.allowed_extensions).toEqual([FIREFOX_EXTENSION_ID])
      expect(firefox.allowed_origins).toBeUndefined()
      expect(existsSync(join(home, '.config/chromium'))).toBe(false)

      const script = readFileSync(launcher, 'utf-8')
      expect(script).toBe(hostLauncherScript('linux', process.execPath, LAUNCHER))
      expect(script).toContain(`bridge-host -- "$@"`)
      expect(statSync(launcher).mode & 0o111).toBe(0o111)

      const again = await run(['mcp', 'install', 'cursor', '--json'], { env })
      expect(again.json().detail.native_host.browsers.map((b: any) => b.status)).toEqual([
        'unchanged',
        'not_detected',
        'not_detected',
        'unchanged',
        'unchanged',
      ])
      const listed = await run(['mcp', 'list', '--json'], { env })
      expect(listed.json().detail.browsers.find((b: any) => b.browser === 'firefox')).toMatchObject(
        {
          detected: true,
          registered: true,
        },
      )
    },
  )

  it.runIf(posix)(
    'mcp uninstall keeps the native host while another agent is registered',
    async () => {
      const home = tempDir()
      const chromeDir =
        process.platform === 'darwin'
          ? 'Library/Application Support/Google/Chrome'
          : '.config/google-chrome'
      for (const dir of ['.cursor', '.gemini', chromeDir])
        mkdirSync(join(home, dir), { recursive: true })
      const env = { GLADOFFICE_HOME: home }
      expect((await run(['mcp', 'install', 'all', '--json'], { env })).code).toBe(0)
      const [chrome] = hostTargets({ platform: process.platform, env, home })
      expect(existsSync(chrome!.manifest)).toBe(true)

      const first = await run(['mcp', 'uninstall', 'cursor', '--json'], { env })
      expect(first.json().detail.native_host).toMatchObject({ kept: true })
      expect(existsSync(chrome!.manifest)).toBe(true)

      const last = await run(['mcp', 'uninstall', 'gemini', '--json'], { env })
      expect(last.json().detail.native_host.browsers[0]).toMatchObject({
        browser: 'chrome',
        status: 'removed',
      })
      expect(existsSync(chrome!.manifest)).toBe(false)
      expect(existsSync(hostLauncherPath({ platform: process.platform, env, home }))).toBe(false)
    },
  )

  it.runIf(posix)('writes the macOS locations', () => {
    const home = tempDir()
    const support = join(home, 'Library', 'Application Support')
    mkdirSync(join(support, 'Microsoft Edge'), { recursive: true })
    mkdirSync(join(support, 'Firefox'), { recursive: true })
    const o = { platform: 'darwin' as const, env: {}, home }
    const { launcher, browsers } = installHost({
      ...o,
      node: '/usr/local/bin/node',
      cli: '/x/gladoffice',
    })
    expect(launcher).toBe(join(support, 'GladOffice', 'bridge-host'))
    expect(browsers.filter((b) => b.status === 'installed').map((b) => b.manifest)).toEqual([
      join(support, 'Microsoft Edge/NativeMessagingHosts/com.gladoffice.bridge.json'),
      join(support, 'Mozilla/NativeMessagingHosts/com.gladoffice.bridge.json'),
    ])
    expect(uninstallHost(o).browsers.filter((b) => b.status === 'removed')).toHaveLength(2)
  })

  it('follows XDG_CONFIG_HOME for the Chrome family on Linux, but not for Firefox', () => {
    const targets = hostTargets({
      platform: 'linux',
      env: { XDG_CONFIG_HOME: '/cfg' },
      home: '/home/u',
    })
    expect(targets.map((t) => t.manifest)).toEqual([
      '/cfg/google-chrome/NativeMessagingHosts/com.gladoffice.bridge.json',
      '/cfg/chromium/NativeMessagingHosts/com.gladoffice.bridge.json',
      '/cfg/microsoft-edge/NativeMessagingHosts/com.gladoffice.bridge.json',
      '/cfg/BraveSoftware/Brave-Browser/NativeMessagingHosts/com.gladoffice.bridge.json',
      '/home/u/.mozilla/native-messaging-hosts/com.gladoffice.bridge.json',
    ])
  })

  it("registers Windows hosts under HKCU, Brave through Chrome's key", () => {
    const o = {
      platform: 'win32' as const,
      env: {
        LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local',
        APPDATA: 'C:\\Users\\u\\AppData\\Roaming',
      },
      home: 'C:\\Users\\u',
    }
    const targets = hostTargets(o)
    const key = (vendor: string) =>
      `HKCU\\Software\\${vendor}\\NativeMessagingHosts\\com.gladoffice.bridge`
    expect(targets.map((t) => t.registryKey)).toEqual([
      key('Google\\Chrome'),
      key('Chromium'),
      key('Microsoft\\Edge'),
      key('Google\\Chrome'),
      key('Mozilla'),
    ])
    const host = 'C:\\Users\\u\\AppData\\Local\\GladOffice\\native-host\\'
    expect(targets.map((t) => t.manifest)).toEqual([
      `${host}com.gladoffice.bridge.chrome.json`,
      `${host}com.gladoffice.bridge.chrome.json`,
      `${host}com.gladoffice.bridge.chrome.json`,
      `${host}com.gladoffice.bridge.chrome.json`,
      `${host}com.gladoffice.bridge.firefox.json`,
    ])
    expect(targets[4]!.dataDir).toBe('C:\\Users\\u\\AppData\\Roaming\\Mozilla\\Firefox')
    expect(hostLauncherPath(o)).toBe('C:\\Users\\u\\AppData\\Local\\GladOffice\\bridge-host.cmd')
    expect(hostLauncherScript('win32', 'C:\\node\\node.exe', 'C:\\g\\bin\\gladoffice')).toBe(
      '@echo off\r\nrem GladOffice browser bridge (gladoffice mcp install)\r\n"C:\\node\\node.exe" "C:\\g\\bin\\gladoffice" bridge-host -- %*\r\n',
    )
  })

  it.runIf(process.platform === 'win32')('sets and removes the registry keys on Windows', () => {
    const home = tempDir()
    const env = { LOCALAPPDATA: join(home, 'Local'), APPDATA: join(home, 'Roaming') }
    mkdirSync(join(env.LOCALAPPDATA, 'Microsoft', 'Edge', 'User Data'), { recursive: true })
    const keys = new Map<string, string>()
    const registry: Registry = {
      get: (k) => keys.get(k),
      set: (k, v) => void keys.set(k, v),
      remove: (k) => void keys.delete(k),
    }
    const o = { platform: 'win32' as const, env, home, registry }
    installHost({ ...o, node: process.execPath, cli: LAUNCHER })
    const edge = 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.gladoffice.bridge'
    expect([...keys.keys()]).toEqual([edge])
    expect(existsSync(keys.get(edge)!)).toBe(true)
    uninstallHost(o)
    expect(keys.size).toBe(0)
  })
})
