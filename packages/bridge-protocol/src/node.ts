// SPDX-License-Identifier: Apache-2.0
/**
 * Node only: where local endpoints live and how they are found (docs/spec/browser-bridge.md,
 * Hop B). An endpoint (the native-messaging relay for the web app, or the desktop app)
 * listens on `endpointAddress(...)` and publishes `<kind>-<pid>.json` beside it; clients
 * list the live ones, newest first. The user-only directory is the authentication.
 */
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { homedir, userInfo } from 'node:os'
import path from 'node:path'
import { ENDPOINT_KINDS, type EndpointKind } from './constants'

export interface EndpointManifest {
  kind: EndpointKind
  pid: number
  /** Milliseconds since the epoch; the newest live endpoint is the default. */
  startedAt: number
  /** Shown to the user when choosing an app, such as "Chrome" or "GladOffice desktop". */
  label: string
}
export interface Endpoint extends EndpointManifest {
  /** The Unix socket path, or the Windows named pipe, to connect to. */
  address: string
}
export interface EndpointOptions {
  /** Default `process.platform`. */
  platform?: NodeJS.Platform
  /** Default `process.env`. */
  env?: NodeJS.ProcessEnv
  /** Default `os.homedir()`. */
  home?: string
  /** Default `os.userInfo().username`; names Windows pipes. */
  user?: string
  /** Default `process.getuid()`; names the short socket folder. */
  uid?: number
}

const pathsFor = (platform: NodeJS.Platform) => (platform === 'win32' ? path.win32 : path.posix)

/**
 * The endpoint directory: Linux `$XDG_RUNTIME_DIR/gladoffice` (else
 * `~/.cache/gladoffice/run`), macOS `~/Library/Caches/GladOffice/run`, Windows
 * `%LOCALAPPDATA%\GladOffice\run` (manifests only; the sockets are named pipes).
 */
export function endpointDirectory(options: EndpointOptions = {}): string {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const { join } = pathsFor(platform)
  if (platform === 'win32')
    return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'GladOffice', 'run')
  if (platform === 'darwin') return join(home, 'Library', 'Caches', 'GladOffice', 'run')
  return env.XDG_RUNTIME_DIR
    ? join(env.XDG_RUNTIME_DIR, 'gladoffice')
    : join(home, '.cache', 'gladoffice', 'run')
}

/** Thrown when the endpoint directory is not safe to use. */
export class EndpointDirectoryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EndpointDirectoryError'
  }
}

/**
 * Create the directory (mode 0700). On Linux and macOS it must be a real directory owned
 * by this user; a looser mode is tightened. Throws `EndpointDirectoryError` otherwise:
 * another user's directory would let them reach the sockets.
 */
export async function ensureEndpointDirectory(
  dir: string,
  options: Pick<EndpointOptions, 'platform'> = {},
): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if ((options.platform ?? process.platform) === 'win32') return
  const info = await lstat(dir)
  if (!info.isDirectory()) throw new EndpointDirectoryError(`${dir} is not a directory.`)
  if (info.uid !== process.getuid?.())
    throw new EndpointDirectoryError(`${dir} belongs to another user.`)
  if ((info.mode & 0o077) !== 0) await chmod(dir, 0o700)
}

const safeUser = (user: string) => user.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64) || 'user'

/** The longest socket path used: Linux allows 107 bytes, macOS 103. */
const SOCKET_PATH_MAX = 100

/**
 * Where an endpoint listens: `<dir>/<kind>-<pid>.sock`, or on Windows the pipe
 * `\\.\pipe\gladoffice-<user>-<kind>-<pid>`. A socket path longer than 100 bytes (a long
 * `XDG_RUNTIME_DIR` or home folder) moves to `/tmp/gladoffice-<uid>-<hash>/`, `<hash>` the
 * first 12 hex digits of the directory's SHA-256, so every process finds it from the
 * directory alone (docs/spec/browser-bridge.md, Short socket paths).
 */
export function endpointAddress(
  dir: string,
  kind: EndpointKind,
  pid: number,
  options: EndpointOptions = {},
): string {
  const platform = options.platform ?? process.platform
  if (platform === 'win32')
    return `\\\\.\\pipe\\gladoffice-${safeUser(options.user ?? userInfo().username)}-${kind}-${pid}`
  const { join } = pathsFor(platform)
  const plain = join(dir, `${kind}-${pid}.sock`)
  if (Buffer.byteLength(plain) <= SOCKET_PATH_MAX) return plain
  const hash = createHash('sha256').update(dir).digest('hex').slice(0, 12)
  const uid = options.uid ?? process.getuid?.() ?? 0
  return join('/tmp', `gladoffice-${uid}-${hash}`, `${kind}-${pid}.sock`)
}

/**
 * The address an endpoint listens on, with the folder that holds it made and checked
 * (`ensureEndpointDirectory`): the endpoint directory, and the short socket folder when
 * the address moved there. A socket file left behind is removed.
 */
export async function prepareEndpointAddress(
  dir: string,
  kind: EndpointKind,
  pid: number,
  options: EndpointOptions = {},
): Promise<string> {
  const platform = options.platform ?? process.platform
  await ensureEndpointDirectory(dir, { platform })
  const address = endpointAddress(dir, kind, pid, options)
  if (platform === 'win32') return address
  const folder = pathsFor(platform).dirname(address)
  if (folder !== dir) await ensureEndpointDirectory(folder, { platform })
  await rm(address, { force: true })
  return address
}

/** A file on this machine, so the native `path` whatever `platform` a caller names. */
const manifestPath = (dir: string, kind: EndpointKind, pid: number) =>
  path.join(dir, `${kind}-${pid}.json`)

/** Publish an endpoint once it listens (written whole, mode 0600). Answers the file's path. */
export async function writeEndpointManifest(
  dir: string,
  manifest: EndpointManifest,
): Promise<string> {
  const target = manifestPath(dir, manifest.kind, manifest.pid)
  const temporary = `${target}.${process.pid}.tmp`
  const { kind, pid, startedAt, label } = manifest
  await writeFile(temporary, JSON.stringify({ kind, pid, startedAt, label }), { mode: 0o600 })
  await rename(temporary, target)
  return target
}

/** Remove an endpoint's manifest and socket file (on exit, or when found stale). */
export async function removeEndpoint(
  dir: string,
  kind: EndpointKind,
  pid: number,
  options: Pick<EndpointOptions, 'platform'> = {},
): Promise<void> {
  const platform = options.platform ?? process.platform
  await rm(manifestPath(dir, kind, pid), { force: true })
  if (platform === 'win32') return
  const address = endpointAddress(dir, kind, pid, { platform })
  await rm(address, { force: true })
  // the short socket folder goes with its last socket (another relay may still use it)
  const folder = pathsFor(platform).dirname(address)
  if (folder !== dir) await rmdir(folder).catch(() => {})
}

/** Whether a process with this id runs (one of another user counts: it exists). */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const ENTRY = /^(web|desktop)-([1-9]\d{0,9})\.(json|sock)$/

function readManifest(text: string, kind: EndpointKind, pid: number): EndpointManifest | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  const m = value as Partial<EndpointManifest> | null
  if (
    !m ||
    m.kind !== kind ||
    m.pid !== pid ||
    !Number.isFinite(m.startedAt) ||
    typeof m.label !== 'string'
  )
    return undefined
  return { kind, pid, startedAt: m.startedAt!, label: m.label.slice(0, 256) }
}

/**
 * The live endpoints, newest first. Files of a process that is gone are removed. A socket
 * without its manifest (still starting) and an unreadable manifest are skipped. A pid can
 * be reused by another program: a client whose connection is refused treats the endpoint
 * as stale too. On Windows the Store app's endpoints are listed from its package's private
 * copy as well (`packagedEndpointDirectories`).
 */
export async function listEndpoints(
  dir: string,
  options: EndpointOptions & { isAlive?: (pid: number) => boolean } = {},
): Promise<Endpoint[]> {
  const platform = options.platform ?? process.platform
  const dirs = [dir, ...(platform === 'win32' ? await packagedEndpointDirectories(dir) : [])]
  const live: Endpoint[] = []
  for (const each of dirs) live.push(...(await listIn(each, options)))
  return live.sort((a, b) => b.startedAt - a.startedAt)
}

/**
 * The endpoint directory as Microsoft Store (MSIX) apps see it: Windows redirects the
 * folders a packaged app makes under `%LOCALAPPDATA%` to
 * `%LOCALAPPDATA%\Packages\<package>\LocalCache\Local\`, so `GladOffice\run` in each
 * package that has one (docs/spec/browser-bridge.md, Hop B, The Microsoft Store package).
 * Real paths on this machine, so the native `path`.
 */
export async function packagedEndpointDirectories(dir: string): Promise<string[]> {
  const parent = path.dirname(dir)
  if (path.basename(dir) !== 'run' || path.basename(parent) !== 'GladOffice') return []
  const packages = path.join(path.dirname(parent), 'Packages')
  const names = await readdir(packages).catch(() => [] as string[])
  const found: string[] = []
  for (const name of names) {
    const candidate = path.join(packages, name, 'LocalCache', 'Local', 'GladOffice', 'run')
    if ((await lstat(candidate).catch(() => undefined))?.isDirectory()) found.push(candidate)
  }
  return found
}

async function listIn(
  dir: string,
  options: EndpointOptions & { isAlive?: (pid: number) => boolean },
): Promise<Endpoint[]> {
  const platform = options.platform ?? process.platform
  const isAlive = options.isAlive ?? isProcessAlive
  let names: string[]
  try {
    names = await readdir(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const seen = new Map<string, { kind: EndpointKind; pid: number; manifest: boolean }>()
  for (const name of names) {
    const match = ENTRY.exec(name)
    if (!match) continue
    const kind = match[1] as EndpointKind
    if (!ENDPOINT_KINDS.includes(kind)) continue
    const key = `${kind}-${match[2]}`
    const entry = seen.get(key) ?? { kind, pid: Number(match[2]), manifest: false }
    if (match[3] === 'json') entry.manifest = true
    seen.set(key, entry)
  }
  const live: Endpoint[] = []
  for (const { kind, pid, manifest } of seen.values()) {
    if (!isAlive(pid)) {
      await removeEndpoint(dir, kind, pid, { platform })
      continue
    }
    if (!manifest) continue
    const text = await readFile(manifestPath(dir, kind, pid), 'utf8').catch(() => '')
    const found = readManifest(text, kind, pid)
    if (found) live.push({ ...found, address: endpointAddress(dir, kind, pid, options) })
  }
  return live
}

/**
 * The endpoint to use: the newest, or the newest of a kind (`web`, `desktop`), or the
 * one with this process id (`--app <kind|pid>`).
 */
export function pickEndpoint(endpoints: readonly Endpoint[], app?: string): Endpoint | undefined {
  if (!app) return endpoints[0]
  if ((ENDPOINT_KINDS as readonly string[]).includes(app))
    return endpoints.find((endpoint) => endpoint.kind === app)
  return /^\d+$/.test(app) ? endpoints.find((endpoint) => endpoint.pid === Number(app)) : undefined
}
