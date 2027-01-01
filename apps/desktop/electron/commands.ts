// SPDX-License-Identifier: Apache-2.0
// Every command the page may call and the shape of its arguments (docs/spec/desktop-electron.md,
// IPC calls). Validators check types and bounds only; paths are never resolved here, as the
// addon checks each one against the grants.

export type Check = (value: unknown, name: string) => unknown

export function refuse(name: string): never {
  throw new Error(`Refused: ${name} is not valid.`)
}

const PATH = 32_768

export const text =
  (max: number): Check =>
  (value, name) =>
    typeof value === 'string' && value.length <= max ? value : refuse(name)

export const whole =
  (max: number): Check =>
  (value, name) =>
    Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max
      ? value
      : refuse(name)

const flag: Check = (value, name) => (typeof value === 'boolean' ? value : refuse(name))

const oneOf =
  (...values: string[]): Check =>
  (value, name) =>
    values.includes(value as string) ? value : refuse(name)

// napi takes null for an absent Option
export const optional =
  (check: Check): Check =>
  (value, name) =>
    value === undefined || value === null ? null : check(value, name)

/** a number up to `max`, and `max` when absent */
const atMost =
  (max: number): Check =>
  (value, name) =>
    value === undefined || value === null ? max : whole(max)(value, name)

export const READ_CEILING = 2 ** 31

export const list =
  (check: Check, max: number): Check =>
  (value, name) =>
    Array.isArray(value) && value.length <= max
      ? value.map((item, at) => check(item, `${name}[${at}]`))
      : refuse(name)

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** An object with exactly these keys (absent optional ones allowed), checked in this order. */
function fields(shape: Record<string, Check>, value: unknown, name: string): unknown[] {
  const given = value === undefined ? {} : value
  if (!isPlain(given)) refuse(name)
  for (const key of Object.keys(given)) if (!Object.hasOwn(shape, key)) refuse(`${name}.${key}`)
  return Object.entries(shape).map(([key, check]) => check(given[key], `${name}.${key}`))
}

const record =
  (shape: Record<string, Check>): Check =>
  (value, name) => {
    const checked = fields(shape, value, name)
    return Object.fromEntries(Object.keys(shape).map((key, at) => [key, checked[at]]))
  }

/** Any JSON object up to `max` characters as JSON: the core reads its fields itself. */
const json =
  (max: number): Check =>
  (value, name) => {
    if (!isPlain(value)) refuse(name)
    let length = Infinity
    try {
      length = JSON.stringify(value).length
    } catch {
      refuse(name)
    }
    return length <= max ? value : refuse(name)
  }

const path = text(PATH)
const id = text(128)
const PAGE_ENTRY = oneOf('ai-configuration', 'google-drive-sign-in')
const signInService = oneOf('github', 'cloudflare')
// what the phone reads (phone-remote.ts, PhoneState)
const phoneState = record({
  index: whole(9_999),
  slide: text(200),
  notes: text(100_000),
  elapsed: text(40),
  clock: text(40),
  black: flag,
})
const githubPlace = record({
  repository: text(140),
  branch: optional(text(200)),
  folder: optional(text(200)),
  astro: optional(flag),
  hugo: optional(flag),
  actions: optional(flag),
})
// absent fields stay absent, as the core reads them
const githubSite: Check = (value, name) =>
  Object.fromEntries(
    Object.entries(githubPlace(value, name) as object).filter(([, field]) => field !== null),
  )
const contentId = whole(Number.MAX_SAFE_INTEGER)
const ratio: Check = (value, name) =>
  typeof value === 'number' && value > 0 && value < 1_000 ? value : refuse(name)
const filters = list(record({ name: text(256), extensions: list(text(64), 256) }), 64)

export interface Command {
  /** the named arguments, in the order the addon's function takes them */
  readonly args?: Record<string, Check>
  /** takes bytes as the call's body, the addon's last argument */
  readonly body?: boolean
  /** served by the main process, not by the addon function of that name */
  readonly electron?: boolean
}

export const COMMANDS: Readonly<Record<string, Command>> = {
  // open and save, grants
  pick_open_files: { electron: true, args: { multiple: optional(flag), filters } },
  pick_save_file: {
    electron: true,
    args: { suggestedName: optional(text(1024)), currentPath: optional(path), filters },
  },
  // the whole file is held in the main process on its way to the page
  read_file: { args: { path, max: atMost(READ_CEILING) } },
  write_file: { args: { path }, body: true },
  rename_file: { args: { path, name: text(1024) } },
  file_size: { args: { path } },
  read_file_range: {
    args: { path, offset: whole(Number.MAX_SAFE_INTEGER), length: whole(2 ** 31 - 1) },
  },
  get_launch_files: {},
  // package folders
  pick_folder: { electron: true, args: { currentPath: optional(path) } },
  list_dir: { args: { path, limit: optional(whole(2 ** 32 - 1)) } },
  make_dir: { args: { path } },
  file_to_folder: { args: { path }, body: true },
  remove_path: {
    args: { path, kind: optional(oneOf('file', 'directory')), root: optional(path) },
  },
  // git folders
  git_folders: {},
  git_folder_enable: {
    args: { folder: path, document: path, entries: optional(list(path, 100_000)) },
  },
  git_folder_disable: { args: { path } },
  git_folder_of: { args: { path } },
  git_changes: { args: { path }, body: true },
  git_commit: {
    args: { path, message: text(65_536), entries: optional(list(path, 100_000)) },
    body: true,
  },
  git_log: { args: { path } },
  git_read: { args: { path, version: text(256), entries: optional(list(path, 100_000)) } },
  git_compare: { args: { path, version: text(256) } },
  git_set_note: { args: { path, version: text(256), note: text(65_536) } },
  // close guard and window
  close_guard_arm: { electron: true },
  close_guard_answered: { electron: true },
  close_window_now: { electron: true },
  window_minimize: { electron: true },
  window_toggle_maximize: { electron: true },
  window_close: { electron: true },
  window_is_maximized: { electron: true },
  // keychain: the AI entry and Google's sign-in alone, never the main process's own (publish.ts)
  keychain_get: { args: { name: PAGE_ENTRY } },
  keychain_set: { args: { name: PAGE_ENTRY, secret: text(4096) } },
  keychain_delete: { args: { name: PAGE_ENTRY } },
  // fetch (the core checks the URL's scheme and every header again; the main process holds
  // it while offline and asks the user before this computer is reached, agent-guard.ts)
  fetch_send: {
    electron: true,
    args: {
      request: record({
        id,
        url: text(16_384),
        method: optional(oneOf('GET', 'POST', 'PUT', 'PATCH')),
        headers: list(list(text(65_536), 2), 256),
      }),
    },
    body: true,
  },
  fetch_read: { args: { id } },
  fetch_cancel: { electron: true, args: { id } },
  // Google's sign-in in the system's browser (electron/cloud-sign-in.ts; docs/spec/cloud-storage.md, 7)
  cloud_sign_in: {
    electron: true,
    args: {
      client: text(256),
      challenge: text(128),
      wish: oneOf('sign-in', 'open', 'folder'),
      done: text(500),
    },
  },
  cloud_sign_in_cancel: { electron: true, args: { challenge: text(128) } },
  // updates and storage, region
  updates_get: {},
  updates_set_mode: { args: { mode: oneOf('auto', 'notify', 'off') } },
  updates_skip: { args: { version: text(128) } },
  // electron-updater in the main process (electron/updates.ts)
  updates_check: { electron: true },
  updates_install: { electron: true },
  updates_open_download: { electron: true },
  app_storage: {},
  clear_web_cache: { electron: true },
  clear_app_data: { electron: true },
  // offline mode (electron/offline.ts; desktop.md, Offline mode)
  offline_status: { electron: true },
  offline_download: { electron: true, args: { tier: oneOf('essentials', 'everything') } },
  offline_pause: { electron: true },
  offline_remove: { electron: true },
  offline_set_no_network: { electron: true, args: { on: flag } },
  system_region: {},
  // the request guard lets an embed's site in only while it is previewed (policy.ts)
  embed_previewed: { electron: true, args: { frame: optional(text(20_000)) } },
  embed_preview_ended: { electron: true, args: { id: whole(Number.MAX_SAFE_INTEGER) } },
  // where the pointer was on the screen being recorded (screen-share.ts)
  screen_pointer_start: { electron: true },
  screen_pointer_stop: { electron: true },
  // spelling in the documents editor (desktop-electron.md, Spelling in the documents editor)
  spell_languages: { electron: true },
  spell_set_languages: { electron: true, args: { languages: list(text(35), 32) } },
  spell_add_word: { electron: true, args: { word: text(100) } },
  // bridge server
  bridge_receive: {},
  bridge_send: { body: true },
  // local agents (the core admits only an agent the user's settings tick)
  agent_probe: {},
  // the main process asks the user before the addon starts or answers (agent-guard.ts)
  agent_start: { electron: true, args: { entry: text(256) } },
  agent_send: { electron: true, args: { agent: id, line: text(16 * 1024 * 1024) } },
  agent_stop: { args: { agent: id } },
  agent_settings_get: {},
  agent_settings_set: {
    args: { settings: json(1024 * 1024), language: optional(text(35)) },
  },
  // the quick bar's shortcut and the recent file it asked the main window to open
  // (electron/quickbar.ts; desktop.md, Quick bar)
  quickbar_settings: { electron: true },
  quickbar_set_shortcut: { electron: true, args: { shortcut: optional(text(64)) } },
  quickbar_recent: { electron: true },
  // a phone that drives the slide show (electron/phone-remote.ts; docs/spec/phone-remote.md)
  phone_remote_start: {
    electron: true,
    args: {
      words: record({
        lang: text(35),
        dir: oneOf('ltr', 'rtl'),
        ...Object.fromEntries(
          [
            'next',
            'back',
            'black',
            'notes',
            'slides',
            'slide',
            'point',
            'lost',
            'ended',
            'taken',
          ].map((word) => [word, text(500)]),
        ),
      }),
      slides: list(record({ ratio, hidden: flag }), 10_000),
      state: phoneState,
      address: optional(text(45)),
    },
  },
  phone_remote_show: { electron: true, args: { state: phoneState } },
  phone_remote_picture: { electron: true, args: { slide: whole(9_999) }, body: true },
  phone_remote_stop: { electron: true },
  // the articles of a published website (electron/content.ts; docs/spec/site-content.md, 7)
  content_open: {
    electron: true,
    args: {
      repository: text(140),
      branch: optional(text(200)),
      token: optional(text(1_024)),
    },
  },
  content_files: { electron: true, args: { id: contentId } },
  content_texts: { electron: true, args: { id: contentId, shas: list(text(40), 100) } },
  content_blob: { electron: true, args: { id: contentId, sha: text(40) } },
  content_build: { electron: true, args: { id: contentId, commit: text(40) } },
  content_repositories: { electron: true, args: { token: optional(text(1_024)) } },
  content_save: {
    electron: true,
    args: {
      id: contentId,
      message: text(1_000),
      changes: list(
        record({
          path: text(4_096),
          base: optional(text(40)),
          size: optional(whole(100 << 20)),
        }),
        1_000,
      ),
    },
    body: true,
  },
  // a website to the user's own Cloudflare account (electron/publish.ts; docs/spec/publish-site.md)
  publish_status: { electron: true },
  publish_site: {
    electron: true,
    args: {
      name: text(63),
      token: optional(text(1_024)),
      published: optional(record({ account: text(32), name: text(63) })),
      account: optional(text(32)),
    },
    body: true,
  },
  publish_github_status: { electron: true },
  publish_github: {
    electron: true,
    args: {
      site: githubSite,
      document: text(200),
      token: optional(text(1_024)),
    },
    body: true,
  },
  publish_github_forget_token: { electron: true },
  publish_cancel: { electron: true },
  publish_forget_token: { electron: true },
  // in place of a pasted token (electron/sign-in.ts; docs/spec/publish-sign-in.md)
  sign_in_start: { electron: true, args: { service: signInService, done: text(500) } },
  sign_in_end: { electron: true },
  sign_in_cancel: { electron: true },
  sign_in_choices: { electron: true, args: { service: signInService } },
}

/** The addon's arguments for a call, or a refusal. */
export function checkCall(
  command: string,
  args: unknown,
  body: unknown,
  table: Readonly<Record<string, Command>> = COMMANDS,
): unknown[] {
  const known = Object.hasOwn(table, command) ? table[command] : undefined
  if (!known) throw new Error(`Unknown command: ${command.slice(0, 64)}`)
  const checked = fields(known.args ?? {}, args, 'arguments')
  if (!known.body) return body === undefined ? checked : refuse('body')
  return body instanceof Uint8Array ? [...checked, body] : refuse('body')
}
