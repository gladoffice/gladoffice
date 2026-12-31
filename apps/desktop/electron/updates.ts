// SPDX-License-Identifier: Apache-2.0
// Updates in the main process (docs/spec/desktop-electron.md, Updates): electron-updater
// checks and downloads, the addon keeps the policy and checks each package's signature, and
// only a verified package installs, when the app quits.
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  dropStaged,
  identity,
  pendingFolder,
  replaceable,
  roomFor,
  stage,
  swapIn,
} from './appimage'
import { within } from './paths'

export interface Status {
  state: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'failed'
  version?: string
  action?: 'install' | 'offer' | 'system-updater' | 'download'
}

/** The addon's update policy (native/core/src/updates.rs). */
export interface UpdatesAddon {
  updatesDue(): boolean
  updatesSystemManaged(): boolean
  updatesFound(latest: string | null, automatic: boolean): Status
  updatesStatus(status: Status): void
  updatesVerify(file: string, signature: string, version: string, key: string | null): Promise<void>
}

/** What is used of electron-updater's updater (an AppImage, NSIS or Linux package one). */
export interface Updater {
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } } | null>
  downloadUpdate(): Promise<string[]>
  install(isSilent: boolean, isForceRunAfter: boolean): boolean
}

interface Options {
  addon: UpdatesAddon
  /** electron-updater, made on first use */
  updater: () => Updater
  /** tells the page (`update-status`) */
  send: (status: Status) => void
  fetchSignature: (url: string) => Promise<Uint8Array>
  quit: () => void
  /** GLADOFFICE_UPDATE_URL, the tests' local feed */
  feed?: string
  /** another public key, a development run's only */
  key: string | null
  /** electron-updater's folder, where it downloads */
  cache: string
  /** the running AppImage's own file, which this module replaces itself (appimage.ts) */
  appImage?: string
}

const REPOSITORY = 'https://github.com/gladoffice/gladoffice/releases'
const RELEASES = `${REPOSITORY}/download/`
const HOUR = 60 * 60 * 1000

/** What is used of a fetch: the session's own, so the request guard sees every request. */
export type Fetch = (
  url: string,
  init?: { method?: string },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>

/**
 * electron-updater's feed for this system's package, as electron-builder names it. macOS has
 * none, as an unsigned app cannot update itself: its package marks a release that is for it.
 */
function feedFile(platform: string, arch: string): string {
  if (platform === 'win32') return 'latest.yml'
  return platform === 'darwin' ? `GladOffice-macos-${arch}.dmg` : 'latest-linux.yml'
}

/** A version's channel: its first pre-release identifier (`alpha` in 1.0.0-alpha.2), else null. */
const channelOf = (version: string) => /^\d+\.\d+\.\d+-([0-9A-Za-z]+)/.exec(version)?.[1] ?? null

/**
 * The channel rule of electron-updater's GitHub provider, which the generic provider does not
 * apply: a stable copy takes stable releases only, a beta one beta or stable, an alpha one
 * alpha, beta or stable, any other channel its own or stable.
 */
function eligible(current: string, candidate: string): boolean {
  const [mine, theirs] = [channelOf(current), channelOf(candidate)]
  if (theirs === null) return true
  return theirs === mine || (mine === 'alpha' && theirs === 'beta')
}

/**
 * The newest release of this copy's channel that carries this system's feed: the generic
 * provider's URL and the release's version; null when none of the releases feed's entries
 * does. A release may hold only the web app or another system's packages
 * (desktop-electron.md, Updates › Which release), so neither the newest entry nor GitHub's
 * latest will do.
 */
export async function releaseWithFeed(
  platform: string,
  current: string,
  fetch: Fetch,
  arch: string = process.arch,
): Promise<{ url: string; version: string } | null> {
  const atom = await fetch(`${REPOSITORY}.atom`)
  if (!atom.ok) throw new Error(`the releases feed answered ${atom.status}`)
  const tags = new Set(
    [...(await atom.text()).matchAll(/\/releases\/tag\/(v\d[0-9A-Za-z.-]*)"/g)].map(
      ([, tag]) => tag!,
    ),
  )
  for (const tag of tags) {
    const version = tag.slice(1)
    if (!eligible(current, version)) continue
    const url = `${RELEASES}${tag}/`
    const found = await fetch(url + feedFile(platform, arch), { method: 'HEAD' })
    if (found.ok) return { url, version }
    if (found.status !== 404) throw new Error(`${tag}'s feed answered ${found.status}`)
  }
  return null
}

/** A package's signature: beside it on the test feed, else on its version's GitHub release. */
export function signatureUrl(file: string, version: string, feed?: string): string {
  const name = `${basename(file)}.minisig`
  if (feed) return new URL(name, feed.endsWith('/') ? feed : `${feed}/`).href
  return `${RELEASES}v${version}/${encodeURIComponent(name)}`
}

/** How this copy was installed (desktop-electron.md, Which package this is). */
export function packageKind(
  platform: string,
  packaged: boolean,
  env: Record<string, string | undefined>,
  resources: string,
  execPath = process.execPath,
): 'appimage' | 'nsis' | 'deb' | 'rpm' | 'flatpak' | 'dmg' | 'other' {
  if (platform === 'win32' && packaged) return 'nsis'
  if (platform === 'darwin' && packaged) return 'dmg'
  if (platform !== 'linux') return 'other'
  if (!packaged) return env.APPIMAGE ? 'appimage' : 'other'
  try {
    // electron-builder's mark in a .deb or .rpm, scripts/flatpak.mjs's in a Flatpak
    const type = readFileSync(join(resources, 'package-type'), 'utf8').trim()
    return type === 'deb' || type === 'rpm' || type === 'flatpak' ? type : 'other'
  } catch {
    // none: an AppImage or an unpacked copy, which has another AppImage's variables when that
    // program opened it
  }
  try {
    const own = env.APPIMAGE && env.APPDIR && within(execPath, realpathSync(env.APPDIR), platform)
    return own ? 'appimage' : 'other'
  } catch {
    return 'other'
  }
}

export class Updates {
  private checking?: Promise<Status>
  private downloading = false
  private requests = 0
  /** the version downloaded and verified, and its file */
  private ready?: { version: string; file: string }
  /** a verified update installs when the app quits; true starts the new version */
  private installAtQuit?: boolean
  private givesWay = false
  /** the version an AppImage could not install, kept in the cache folder over a restart */
  private failed?: string
  /** the AppImage's file as the app started from it */
  private readonly ownFile?: string

  constructor(private readonly options: Options) {
    if (options.appImage) this.ownFile = identity(options.appImage)
  }

  /** A check or download the policy allowed is running: the request guard lets it out. */
  get requesting(): boolean {
    return this.requests > 0
  }

  /** Ten seconds after start, then hourly: a check when the policy says one is due. */
  start(): void {
    const { appImage } = this.options
    // a run that ended without quitting normally left it; the check copies the download again
    if (appImage) dropStaged(appImage)
    const tick = () => {
      if (this.options.addon.updatesDue()) void this.check(true)
    }
    setTimeout(() => {
      tick()
      setInterval(tick, HOUR)
    }, 10_000)
  }

  /** One check at a time; the app's own (`automatic`) tells the page what it found. */
  check(automatic: boolean): Promise<Status> {
    this.checking ??= this.run(automatic).finally(() => (this.checking = undefined))
    return this.checking
  }

  /** Update now: download and verify, then quit, install and start the new version. */
  install(current: Status): Status {
    if (this.downloading || !current.version) return current
    if (this.byHand(current.version)) {
      const status = this.set({ state: 'available', version: current.version, action: 'download' })
      this.options.send(status)
      return status
    }
    if (current.state === 'ready') {
      // a package cleaned away meanwhile is downloaded again
      if (!this.waiting(current.version)) return this.download(current.version, true)
      this.installAtQuit = true
      this.options.quit()
      return current
    }
    if (current.state !== 'available' || !['install', 'offer'].includes(current.action ?? ''))
      return current
    return this.download(current.version, true)
  }

  /** This version is downloaded and verified, and its file is still there. */
  private waiting(version?: string): boolean {
    return !!this.ready && this.ready.version === version && existsSync(this.ready.file)
  }

  private get failedFile(): string {
    return join(this.options.cache, 'not-installed')
  }

  /** An AppImage that cannot be replaced with this version: the user downloads it by hand. */
  private byHand(version: string): boolean {
    const { appImage, cache } = this.options
    if (!appImage) return false
    if (!replaceable(appImage, this.ownFile)) return true
    if (this.waiting(version)) return false
    if (!this.failed && existsSync(this.failedFile))
      this.failed = readFileSync(this.failedFile, 'utf8')
    return this.failed === version || !roomFor(appImage, cache)
  }

  /** Not downloaded again every day only to fail again. */
  private remember(version: string): void {
    this.failed = version
    try {
      mkdirSync(this.options.cache, { recursive: true })
      writeFileSync(this.failedFile, version)
    } catch (error) {
      console.error('GladOffice: the failed update could not be noted', error)
    }
  }

  /** Clear all data: an update waiting to install goes, and the folder where they download. */
  forget(): void {
    // a running download ends as it would have
    if (this.downloading) return
    this.ready = undefined
    this.installAtQuit = undefined
    this.failed = undefined
    if (this.options.appImage) dropStaged(this.options.appImage)
    this.set({ state: 'idle' })
    this.drop(this.options.cache)
  }

  private drop(folder: string): void {
    try {
      rmSync(folder, { recursive: true, force: true })
    } catch (error) {
      // a file in use must not keep the page from starting anew, nor the app from quitting
      console.error("GladOffice: the updater's cache could not be deleted", error)
    }
  }

  /**
   * An installer or uninstaller closes the app: a second installer, started at quit, would run
   * against it. False once the user closes it, having kept it open.
   */
  giveWay(way: boolean): void {
    this.givesWay = way
  }

  /** The app quits normally (Electron's `quit`): a verified update installs now. */
  quitting(): void {
    if (this.installAtQuit === undefined || this.givesWay) return
    const { appImage } = this.options
    if (appImage) {
      swapIn(appImage, this.ownFile, this.installAtQuit)
      this.drop(this.options.cache)
      // still beside the installed one: the rename was refused
      if (this.waiting(this.ready?.version)) this.remember(this.ready!.version)
      return
    }
    try {
      // never silent: electron-builder's installer removes the old version before it unpacks the
      // new one, and only with its window does it hold Windows back from shutting down meanwhile
      this.options.updater().install(false, this.installAtQuit)
    } catch (error) {
      console.error('GladOffice: the update could not be installed', error)
    }
  }

  private set(status: Status): Status {
    this.options.addon.updatesStatus(status)
    return status
  }

  private async request<T>(work: () => Promise<T>): Promise<T> {
    this.requests++
    try {
      return await work()
    } finally {
      this.requests--
    }
  }

  private async run(automatic: boolean): Promise<Status> {
    const { addon } = this.options
    if (addon.updatesSystemManaged()) return { state: 'idle' }
    this.set({ state: 'checking' })
    let latest: string | null
    try {
      const found = await this.request(() => this.options.updater().checkForUpdates())
      latest = found?.isUpdateAvailable ? found.updateInfo.version : null
    } catch (error) {
      console.error('GladOffice: the update check failed', error)
      // still the day's check: an app without a network does not retry every hour
      addon.updatesFound(null, automatic)
      return this.set({ state: 'failed' })
    }
    // a download whose version the user installed another way: nothing else would delete it
    if (!latest && !this.ready && !this.downloading) this.drop(pendingFolder(this.options.cache))
    let status = addon.updatesFound(latest, automatic)
    if (status.state === 'available' && this.waiting(status.version))
      return this.set({ state: 'ready', version: status.version })
    // looked at before hundreds of megabytes are downloaded for nothing
    if (status.state === 'available' && this.byHand(status.version!))
      status = this.set({ ...status, action: 'download' })
    if (status.state === 'available' && status.action === 'install')
      return this.download(status.version!, false)
    if (automatic) this.options.send(status)
    return status
  }

  private download(version: string, restart: boolean): Status {
    // a second flow would take the first one's verified flags for its own unverified file
    if (this.downloading) return { state: 'downloading', version }
    this.downloading = true
    void this.fetchAndVerify(version, restart)
    return this.set({ state: 'downloading', version })
  }

  private async fetchAndVerify(version: string, restart: boolean): Promise<void> {
    const { addon, appImage, feed } = this.options
    let status: Status = { state: 'failed' }
    // electron-updater replaces the file a verified version left: until the new one is
    // verified, nothing installs at quit
    this.ready = undefined
    this.installAtQuit = undefined
    try {
      const [download] = await this.request(() => this.options.updater().downloadUpdate())
      if (!download) throw new Error('nothing was downloaded')
      let file = download
      if (appImage) {
        // a full disk or a folder that refuses the file: the user gets the download page
        status = { state: 'available', version, action: 'download' }
        file = await stage(download, appImage)
        status = { state: 'failed' }
      }
      const signature = `${download}.minisig`
      // one left by an earlier run must not stand in for a signature that cannot be fetched
      rmSync(signature, { force: true })
      const url = signatureUrl(download, version, feed)
      const signed = await this.request(() => this.options.fetchSignature(url)).catch(
        (error: unknown) => console.error(`GladOffice: no update signature at ${url}`, error),
      )
      // without one the addon's check fails and deletes the file it checked
      if (signed) writeFileSync(signature, signed)
      await addon
        .updatesVerify(file, signature, version, this.options.key)
        .catch((error: unknown) => {
          // an AppImage's check read the copy: the refused download goes too
          rmSync(download, { force: true })
          throw error
        })
      this.ready = { version, file }
      this.installAtQuit = restart
      status = { state: 'ready', version }
    } catch (error) {
      console.error('GladOffice: the update was not installed', error)
      if (status.action === 'download') this.remember(version)
    } finally {
      this.downloading = false
    }
    this.options.send(this.set(status))
    if (status.state === 'ready' && restart) this.options.quit()
  }
}
