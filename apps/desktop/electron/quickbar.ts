// SPDX-License-Identifier: Apache-2.0
// The quick bar's rules that need no window (docs/spec/desktop.md, Quick bar and file manager
// menus; desktop-electron.md, The quick bar window): what a launch hands it, the files it
// holds, its shortcut setting, where a result is written and what its page may call.
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { open, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  type Check,
  type Command,
  checkCall,
  list,
  optional,
  refuse,
  text,
  whole,
} from './commands'
import { within } from './paths'

const QUICKBAR_SWITCH = '--quickbar'

const isFile = (path: string) => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * The files a `--quickbar` launch names, resolved against its folder: existing files only, each
 * once; undefined for a launch without the switch.
 */
export function quickBarLaunch(argv: readonly string[], cwd: string): string[] | undefined {
  const at = argv.indexOf(QUICKBAR_SWITCH)
  if (at < 0) return undefined
  const paths = argv
    .slice(at + 1)
    .filter((arg) => !arg.startsWith('-'))
    .map((arg) => resolve(cwd, arg))
  return [...new Set(paths)].filter(isFile)
}

// the system's own resolution first: on Windows it gives each name its case on disk and its
// long form for an 8.3 short one (RUNNER~1); Node's own, for a drive the system cannot resolve
const realPath = (path: string) => {
  for (const real of [realpathSync.native, realpathSync]) {
    try {
      return real(path)
    } catch {
      // the next resolution, then none
    }
  }
  return undefined
}

/**
 * The given paths the bar may hold: regular files, by their real path (a link is followed once,
 * when given), never inside the app's own folders (its data, its keys, its resources).
 */
export function admitted(paths: readonly string[], ownFolders: readonly string[]): string[] {
  const own = ownFolders.flatMap((folder) => realPath(folder) ?? [])
  const inside = (path: string) => own.some((folder) => within(path, folder, process.platform))
  return [
    ...new Set(
      paths.flatMap((path) => {
        const real = realPath(path)
        return real && isFile(real) && !inside(real) ? [real] : []
      }),
    ),
  ]
}

/** Explorer starts the app once per selected file, each a moment after the last */
const TOGETHER_MS = 2_000

export class GivenFiles {
  #paths: string[] = []
  #at = -Infinity

  give(paths: readonly string[], now: number): void {
    if (!paths.length) return
    if (now - this.#at > TOGETHER_MS) this.#paths = []
    this.#at = now
    for (const path of paths) if (!this.#paths.includes(path)) this.#paths.push(path)
  }

  paths(): string[] {
    return [...this.#paths]
  }

  clear(): void {
    this.#paths = []
    this.#at = -Infinity
  }
}

/** Ctrl+Alt+Space, and on macOS ⌃⌥⌘Space: ⌥⌘Space is Finder's search, ⌃⌥Space an input source */
export const defaultShortcut = (platform: string): string =>
  platform === 'darwin' ? 'Control+Alt+Command+Space' : 'Control+Alt+Space'

const KEY = /^(?:[A-Z0-9]|Space|F(?:[1-9]|1[0-2]))$/

/**
 * An Electron accelerator the quick bar may take: modifiers, each once, then one key; at least
 * one modifier besides Shift, so a plain key is never taken from every program.
 */
export function validShortcut(value: unknown, platform: string): value is string {
  if (typeof value !== 'string' || value.length > 64) return false
  const parts = value.split('+')
  const key = parts.pop()!
  const modifiers = ['Control', 'Alt', 'Shift', ...(platform === 'darwin' ? ['Command'] : [])]
  return (
    KEY.test(key) &&
    parts.every((part) => modifiers.includes(part)) &&
    new Set(parts).size === parts.length &&
    parts.some((part) => part !== 'Shift')
  )
}

/** The shortcut in `quickbar.json`: null when turned off, the default when unset or unreadable. */
export function readShortcut(file: string, platform: string): string | null {
  try {
    const setting = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (setting && typeof setting === 'object' && 'shortcut' in setting) {
      const { shortcut } = setting
      if (shortcut === null) return null
      if (validShortcut(shortcut, platform)) return shortcut
    }
  } catch {
    // a missing or broken file is no choice
  }
  return defaultShortcut(platform)
}

export function writeShortcut(
  file: string,
  shortcut: string | null,
  platform: string = process.platform,
): void {
  if (shortcut !== null && !validShortcut(shortcut, platform))
    throw new Error(`${shortcut} is not a shortcut the quick bar takes`)
  writeFileSync(file, JSON.stringify({ shortcut }))
}

/** `report.pdf`, then `report (2).pdf`, `report (3).pdf`… */
function freeName(name: string, n: number): string {
  if (n === 1) return name
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
}

const REFUSED = new Set(['EACCES', 'EPERM', 'EROFS'])

/**
 * Writes a result in the first folder that takes it, under the first name no file has, and
 * answers its path. A folder that refuses the write passes it to the next one (Downloads).
 */
export async function writeResult(
  folders: readonly string[],
  name: string,
  bytes: Uint8Array,
): Promise<string> {
  for (const [at, folder] of folders.entries()) {
    try {
      return await writeFree(folder, name, bytes)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (at === folders.length - 1 || !REFUSED.has(code ?? '')) throw error
    }
  }
  throw new Error('No folder to write in')
}

async function writeFree(folder: string, name: string, bytes: Uint8Array): Promise<string> {
  for (let n = 1; n <= 1_000; n++) {
    const path = join(folder, freeName(name, n))
    // `wx`: an existing file is never replaced, even one made since the name was free
    const file = await open(path, 'wx').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'EEXIST') return undefined
      throw error
    })
    if (!file) continue
    try {
      await file.writeFile(bytes)
      await file.close()
      return path
    } catch (error) {
      await file.close().catch(() => undefined)
      await rm(path, { force: true })
      throw error
    }
  }
  throw new Error(`No free name for ${name}`)
}

/**
 * what no conversion writes and a click on would run or follow (Windows, macOS, Linux); a
 * name with a hyphen in its extension (`library-ms`, `settingcontent-ms`) has none here and
 * is refused already
 */
const RUNS = new Set(
  [
    'app application appx bat chm cmd com command cpl desktop dll exe fileloc gadget hta inetloc',
    'ins isp jar jnlp js jse lnk msc msi msix msp pif ps1 psm1 reg run scf scr sh sys terminal',
    'url vbe vbs webloc workflow ws wsf wsh',
  ]
    .join(' ')
    .split(' '),
)
// Windows: the device names in any case, with or without an extension
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i

/**
 * A result's name as the runner gives it (`<name>.<ext>`): no folder, no hidden file, no
 * Windows stream (`:`) or device name, no trailing dot or space, and no extension that runs.
 */
const resultName: Check = (value, name) => {
  if (typeof value !== 'string' || value.length > 255) return refuse(name)
  const ext = /\.([a-z0-9]{1,16})$/i.exec(value)?.[1]?.toLowerCase()
  const plain =
    !!ext &&
    !RUNS.has(ext) &&
    !value.startsWith('.') &&
    !/[ .]$/.test(value) &&
    !DEVICE.test(value) &&
    ![...value].some((char) => '/\\:'.includes(char) || char.charCodeAt(0) < 0x20)
  return plain ? value : refuse(name)
}

const extension: Check = (value, name) =>
  typeof value === 'string' && /^[a-z0-9]{1,16}$/i.test(value) ? value : refuse(name)

const index = whole(Number.MAX_SAFE_INTEGER)

/** What the quick bar's page may call (desktop-electron.md, The quick bar window). */
const QUICKBAR_COMMANDS: Readonly<Record<string, Command>> = {
  files: {},
  read: { args: { index } },
  pick: { args: { extensions: optional(list(extension, 1_000)) } },
  write: { args: { index: optional(index), name: resultName }, body: true },
  open_source: { args: { index } },
  open_result: { args: { id: index } },
  reveal_result: { args: { id: index } },
  open_recent: { args: { id: text(128) } },
  open_file: {},
  open_app: {},
  clear: {},
  hide: {},
}

export const checkQuickBarCall = (command: string, args: unknown, body: unknown): unknown[] =>
  checkCall(command, args, body, QUICKBAR_COMMANDS)

interface Sent {
  sender: { mainFrame: unknown }
  senderFrame: { origin: string } | null | undefined
}

/** Only the bar's own page (`bar`, its web contents), its top frame, at the app's origin. */
export const fromBar = (event: Sent, bar: unknown, origin: string): boolean =>
  !!bar &&
  event.sender === bar &&
  event.senderFrame === event.sender.mainFrame &&
  event.senderFrame?.origin === origin

/** a given file's bytes, refused past the gate's read ceiling */
export const readGiven = (path: string, max: number): Promise<Uint8Array> =>
  statSync(path).size > max ? Promise.reject(new Error('The file is too large.')) : readFile(path)
