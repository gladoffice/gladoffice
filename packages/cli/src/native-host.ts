// SPDX-License-Identifier: Apache-2.0
/**
 * The browser bridge's native messaging host registration (docs/spec/browser-bridge.md,
 * Native host registration): a launcher script that starts `gladoffice bridge-host`, and
 * one manifest per supported browser (files on Linux and macOS, registry keys pointing
 * at manifest files on Windows).
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  chromeAllowedOrigins,
  FIREFOX_EXTENSION_ID,
  NATIVE_HOST_NAME,
} from '@gladoffice/bridge-protocol'

const BROWSERS = ['chrome', 'chromium', 'edge', 'brave', 'firefox'] as const
export type BrowserId = (typeof BROWSERS)[number]
type Family = 'chrome' | 'firefox'

export interface HostOptions {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  home: string
}

export interface HostTarget {
  browser: BrowserId
  label: string
  family: Family
  /** The browser's user data directory: the browser counts as installed when it exists. */
  dataDir: string
  /** Where the manifest is written. */
  manifest: string
  /** Windows: the HKCU key whose default value is the manifest's path. */
  registryKey?: string
}

const LABELS: Record<BrowserId, string> = {
  chrome: 'Chrome',
  chromium: 'Chromium',
  edge: 'Edge',
  brave: 'Brave',
  firefox: 'Firefox',
}
const familyOf = (browser: BrowserId): Family => (browser === 'firefox' ? 'firefox' : 'chrome')
const FILE = `${NATIVE_HOST_NAME}.json`

/** Per platform: [user data directory, manifest directory, Windows registry vendor path]. */
function locations(browser: BrowserId, o: HostOptions): [string, string, string?] {
  const { home, env } = o
  if (o.platform === 'win32') {
    const { join } = path.win32
    const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    const roaming = env.APPDATA || join(home, 'AppData', 'Roaming')
    const hostDir = join(local, 'GladOffice', 'native-host')
    const manifest = join(hostDir, `${NATIVE_HOST_NAME}.${familyOf(browser)}.json`)
    const data: Record<BrowserId, [string, string]> = {
      chrome: [join(local, 'Google', 'Chrome', 'User Data'), 'Google\\Chrome'],
      chromium: [join(local, 'Chromium', 'User Data'), 'Chromium'],
      edge: [join(local, 'Microsoft', 'Edge', 'User Data'), 'Microsoft\\Edge'],
      // Brave reads Chrome's key (no guide of its own; as KeePassXC's installer does)
      brave: [join(local, 'BraveSoftware', 'Brave-Browser', 'User Data'), 'Google\\Chrome'],
      firefox: [join(roaming, 'Mozilla', 'Firefox'), 'Mozilla'],
    }
    const [dataDir, vendor] = data[browser]
    return [
      dataDir,
      manifest,
      `HKCU\\Software\\${vendor}\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
    ]
  }
  const { join } = path.posix
  if (o.platform === 'darwin') {
    const support = join(home, 'Library', 'Application Support')
    const dirs: Record<BrowserId, [string, string]> = {
      chrome: ['Google/Chrome', 'Google/Chrome/NativeMessagingHosts'],
      chromium: ['Chromium', 'Chromium/NativeMessagingHosts'],
      edge: ['Microsoft Edge', 'Microsoft Edge/NativeMessagingHosts'],
      brave: ['BraveSoftware/Brave-Browser', 'BraveSoftware/Brave-Browser/NativeMessagingHosts'],
      firefox: ['Firefox', 'Mozilla/NativeMessagingHosts'],
    }
    const [data, hosts] = dirs[browser]
    return [join(support, data), join(support, hosts, FILE)]
  }
  if (browser === 'firefox')
    return [join(home, '.mozilla'), join(home, '.mozilla', 'native-messaging-hosts', FILE)]
  const config = env.XDG_CONFIG_HOME || join(home, '.config')
  const data = {
    chrome: 'google-chrome',
    chromium: 'chromium',
    edge: 'microsoft-edge',
    brave: 'BraveSoftware/Brave-Browser',
  }[browser]
  return [join(config, data), join(config, data, 'NativeMessagingHosts', FILE)]
}

export function hostTargets(o: HostOptions): HostTarget[] {
  return BROWSERS.map((browser) => {
    const [dataDir, manifest, registryKey] = locations(browser, o)
    return {
      browser,
      label: LABELS[browser],
      family: familyOf(browser),
      dataDir,
      manifest,
      ...(registryKey ? { registryKey } : {}),
    }
  })
}

/** The launcher every manifest's `path` names. */
export function hostLauncherPath(o: HostOptions): string {
  if (o.platform === 'win32') {
    const { join } = path.win32
    return join(
      o.env.LOCALAPPDATA || join(o.home, 'AppData', 'Local'),
      'GladOffice',
      'bridge-host.cmd',
    )
  }
  const { join } = path.posix
  return o.platform === 'darwin'
    ? join(o.home, 'Library', 'Application Support', 'GladOffice', 'bridge-host')
    : join(o.home, '.local', 'share', 'gladoffice', 'bridge-host')
}

const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`

/**
 * Runs this install's Node with the CLI launcher. A manifest cannot pass arguments; the
 * browser's own ones (its origin, Windows' --parent-window) follow `--`.
 */
export function hostLauncherScript(platform: NodeJS.Platform, node: string, cli: string): string {
  if (platform === 'win32')
    return `@echo off\r\nrem GladOffice browser bridge (gladoffice mcp install)\r\n"${node}" "${cli}" bridge-host -- %*\r\n`
  return `#!/bin/sh\n# GladOffice browser bridge (gladoffice mcp install)\nexec ${shellQuote(node)} ${shellQuote(cli)} bridge-host -- "$@"\n`
}

export function hostManifest(
  family: 'chrome' | 'firefox',
  launcher: string,
): Record<string, unknown> {
  return {
    name: NATIVE_HOST_NAME,
    description:
      'GladOffice browser bridge: lets AI tools on this computer work in GladOffice tabs',
    path: launcher,
    type: 'stdio',
    ...(family === 'firefox'
      ? { allowed_extensions: [FIREFOX_EXTENSION_ID] }
      : { allowed_origins: chromeAllowedOrigins() }),
  }
}

/** The HKCU keys the Windows registration touches (injected in tests). */
export interface Registry {
  get(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): void
}

/** `reg.exe` on Windows. */
export const windowsRegistry: Registry = {
  get(key) {
    const r = spawnSync('reg', ['query', key, '/ve'], { encoding: 'utf8', windowsHide: true })
    if (r.status !== 0) return undefined
    return /REG_SZ\s+(.*)$/m.exec(r.stdout)?.[1]?.trim()
  },
  set(key, value) {
    const r = spawnSync('reg', ['add', key, '/ve', '/t', 'REG_SZ', '/d', value, '/f'], {
      encoding: 'utf8',
      windowsHide: true,
    })
    if (r.status !== 0) throw new Error(`reg add ${key} failed: ${r.stderr.trim()}`)
  },
  remove(key) {
    spawnSync('reg', ['delete', key, '/f'], { windowsHide: true })
  },
}

export type HostStatus =
  'installed' | 'updated' | 'unchanged' | 'not_detected' | 'removed' | 'absent' | 'kept'

export interface HostRow {
  browser: BrowserId
  label: string
  detected: boolean
  manifest: string
  registered: boolean
  status?: HostStatus
  registryKey?: string
}

export interface HostIo extends HostOptions {
  registry?: Registry
}

const readText = (file: string) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

export function registered(t: HostTarget, o: HostIo): boolean {
  if (!existsSync(t.manifest)) return false
  if (!t.registryKey) return true
  return (o.registry ?? windowsRegistry).get(t.registryKey) === t.manifest
}

const row = (t: HostTarget, o: HostIo, status?: HostStatus): HostRow => ({
  browser: t.browser,
  label: t.label,
  detected: existsSync(t.dataDir),
  manifest: t.manifest,
  registered: registered(t, o),
  ...(t.registryKey ? { registryKey: t.registryKey } : {}),
  ...(status ? { status } : {}),
})

/** Each browser and whether the host is registered for it. */
export function hostStatus(o: HostIo): HostRow[] {
  return hostTargets(o).map((t) => row(t, o))
}

/**
 * Writes the launcher (always: the Node path changes with upgrades) and a manifest for
 * every browser found.
 */
export function installHost(o: HostIo & { node: string; cli: string }): {
  launcher: string
  browsers: HostRow[]
} {
  const launcher = hostLauncherPath(o)
  const targets = hostTargets(o)
  const found = targets.filter((t) => existsSync(t.dataDir))
  if (found.length) {
    mkdirSync(path.dirname(launcher), { recursive: true })
    writeFileSync(launcher, hostLauncherScript(o.platform, o.node, o.cli), { mode: 0o755 })
    if (o.platform !== 'win32') chmodSync(launcher, 0o755)
  }
  const browsers = targets.map((t) => {
    if (!existsSync(t.dataDir)) return row(t, o, 'not_detected')
    const text = `${JSON.stringify(hostManifest(t.family, launcher), null, 2)}\n`
    const before = readText(t.manifest)
    const wasRegistered = registered(t, o)
    if (before !== text) {
      mkdirSync(path.dirname(t.manifest), { recursive: true })
      writeFileSync(t.manifest, text)
    }
    if (t.registryKey && (o.registry ?? windowsRegistry).get(t.registryKey) !== t.manifest)
      (o.registry ?? windowsRegistry).set(t.registryKey, t.manifest)
    const status: HostStatus =
      before === undefined
        ? 'installed'
        : before === text && wasRegistered
          ? 'unchanged'
          : 'updated'
    return row(t, o, status)
  })
  return { launcher, browsers }
}

/** Removes every manifest this install wrote, its registry keys and the launcher. */
export function uninstallHost(o: HostIo): { launcher: string; browsers: HostRow[] } {
  const launcher = hostLauncherPath(o)
  const targets = hostTargets(o)
  // on Windows the Chrome family shares one manifest: look before removing anything
  const present = targets.map((t) => existsSync(t.manifest))
  const registry = o.registry ?? windowsRegistry
  targets.forEach((t, i) => {
    if (present[i] && t.registryKey && registry.get(t.registryKey) === t.manifest)
      registry.remove(t.registryKey)
  })
  targets.forEach((t, i) => present[i] && rmSync(t.manifest, { force: true }))
  rmSync(launcher, { force: true })
  return {
    launcher,
    browsers: targets.map((t, i) => row(t, o, present[i] ? 'removed' : 'absent')),
  }
}
