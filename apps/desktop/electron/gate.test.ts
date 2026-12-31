// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { COMMANDS } from './commands'
import { answer, makeGate, type Caller } from './gate'

const ORIGIN = 'app://gladoffice'
const app: Caller = { mainWindow: true, origin: ORIGIN }

function gate() {
  const addon = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => (typeof name === 'string' ? vi.fn((...args) => [name, ...args]) : undefined),
  })
  const electron = { pick_folder: vi.fn((...args: unknown[]) => ['electron', ...args]) }
  return makeGate({ origin: ORIGIN, addon, electron })
}

const call = (caller: Caller, command: unknown, args?: unknown, body?: unknown) =>
  gate()(caller, command, args, body)

describe('the IPC gate', () => {
  it('an unknown command is refused', async () => {
    for (const command of ['no_such', 'native_onnx_run', '__proto__', 'constructor', 'toString'])
      await expect(call(app, command, {})).rejects.toThrow(/Unknown command/)
    await expect(call(app, 42, {})).rejects.toThrow(/Unknown command/)
    await expect(call(app, 'x'.repeat(100_000), {})).rejects.toThrow(/^Unknown command: x{64}$/)
  })

  it('a frame of another origin is refused', async () => {
    for (const origin of [
      'gladoffice-content://localhost',
      'null',
      'https://example.com',
      undefined,
    ])
      await expect(call({ ...app, origin }, 'system_region')).rejects.toThrow(/not the app window/)
    await expect(call({ ...app, mainWindow: false }, 'system_region')).rejects.toThrow(
      /not the app window/,
    )
  })

  // an editor frame calls through the top window's preload, so the gate cannot tell it from
  // the shell (desktop-electron.md, The gate's checks)
  it('every app-origin call is served alike: the origin is the boundary', async () => {
    await expect(call(app, 'keychain_get', { name: 'ai-configuration' })).resolves.toEqual([
      'keychain_get',
      'ai-configuration',
    ])
    await expect(call(app, 'bridge_send', {}, new Uint8Array())).resolves.toEqual([
      'bridge_send',
      new Uint8Array(),
    ])
  })

  it("the page's keychain commands take its own two entries alone", async () => {
    const calls = { keychain_get: {}, keychain_set: { secret: 's' }, keychain_delete: {} }
    for (const [command, more] of Object.entries(calls)) {
      const drive = { name: 'google-drive-sign-in', ...more }
      await expect(call(app, command, drive)).resolves.toContain('google-drive-sign-in')
      for (const name of ['cloudflare-token', 'github-token', 'other', ''])
        await expect(call(app, command, { name, ...more })).rejects.toThrow(/Refused/)
    }
  })

  it('hands the addon its arguments in order and serves Electron commands itself', async () => {
    await expect(
      call(app, 'read_file_range', { length: 10, offset: 4, path: '/a' }),
    ).resolves.toEqual(['read_file_range', '/a', 4, 10])
    // a whole-file read has a ceiling too
    await expect(call(app, 'read_file', { path: '/a' })).resolves.toEqual([
      'read_file',
      '/a',
      2 ** 31,
    ])
    await expect(call(app, 'read_file', { path: '/a', max: 10 })).resolves.toEqual([
      'read_file',
      '/a',
      10,
    ])
    await expect(call(app, 'pick_folder', { currentPath: '/d/x.docx' })).resolves.toEqual([
      'electron',
      '/d/x.docx',
    ])
    await expect(call(app, 'git_folders')).resolves.toEqual(['git_folders'])
    await expect(call(app, 'updates_skip', { version: '1.2.0' })).resolves.toEqual([
      'updates_skip',
      '1.2.0',
    ])
    const bytes = new Uint8Array([1, 2])
    await expect(call(app, 'git_commit', { path: '/a', message: 'm' }, bytes)).resolves.toEqual([
      'git_commit',
      '/a',
      'm',
      null,
      bytes,
    ])
  })

  it('unknown keys, wrong types and oversized values are refused', async () => {
    const refused = [
      ['read_file', { path: '/a', extra: 1 }],
      ['read_file', { path: '/a', ['__proto__']: 1 }],
      ['read_file', { path: 7 }],
      ['read_file', {}],
      ['read_file', '/a'],
      ['read_file', ['/a']],
      ['read_file', null],
      ['read_file', { path: 'x'.repeat(32_769) }],
      ['read_file', { path: '/a', max: -1 }],
      ['read_file', { path: '/a', max: 1.5 }],
      ['read_file', { path: '/a', max: '10' }],
      ['read_file', { path: '/a', max: 2 ** 31 + 1 }],
      ['read_file_range', { path: '/a', offset: 0, length: 2 ** 31 }],
      ['read_file_range', { path: '/a', offset: Number.NaN, length: 1 }],
      ['remove_path', { path: '/a', kind: 'symlink' }],
      ['rename_file', { path: '/a', name: 'n'.repeat(1025) }],
      ['list_dir', { path: '/a', limit: 2 ** 32 }],
      ['git_read', { path: '/a', version: 'v', entries: 'all' }],
      ['git_read', { path: '/a', version: 'v', entries: [1] }],
      ['git_set_note', { path: '/a', version: 'v', note: 'n'.repeat(65_537) }],
      ['keychain_set', { name: 'ai-configuration', secret: 's'.repeat(4097) }],
      ['cloud_sign_in', { client: 'c', challenge: 'x', wish: 'other', done: '' }],
      ['cloud_sign_in_cancel', {}],
      ['publish_site', { name: 'n'.repeat(64) }],
      ['publish_site', { name: 'n', published: { account: 'a' } }],
      ['publish_github', { document: 'd', site: { repository: 'r'.repeat(141) } }],
      ['publish_github', { document: 'd', site: { repository: 'a/b', astro: 'yes' } }],
      ['publish_github', { document: 'd', site: { repository: 'a/b', hugo: 'yes' } }],
      ['content_open', { repository: 'r'.repeat(141) }],
      ['content_texts', { id: 1, shas: Array.from({ length: 101 }, () => 'a') }],
      ['content_blob', { id: '1', sha: 'a' }],
      ['content_save', { id: 1, message: 'm', changes: [{ path: 'a', size: -1 }] }],
      ['updates_set_mode', { mode: 'always' }],
      ['updates_skip', { version: 'v'.repeat(129) }],
      ['updates_skip', {}],
      ['updates_check', { automatic: true }],
      ['updates_install', { version: '9.9.9' }],
      ['pick_open_files', { multiple: 'yes', filters: [] }],
      ['pick_open_files', { multiple: true, filters: [{ name: 'x', extensions: 'docx' }] }],
      [
        'pick_open_files',
        { multiple: true, filters: Array(65).fill({ name: 'x', extensions: [] }) },
      ],
      ['pick_save_file', { suggestedName: 'a', currentPath: '/a', filters: [], parent: 1 }],
      ['fetch_send', { request: JSON.stringify({ id: 'a', url: 'https://x', headers: [] }) }],
      ['fetch_send', { request: { id: 'a', url: 'https://x', headers: [['a', 'b', 'c']] } }],
      ['fetch_send', { request: { id: 'a', url: 'https://x', method: 'DELETE', headers: [] } }],
      ['fetch_send', { request: { id: 'a', url: 'https://x', headers: [], extra: 1 } }],
      ['system_region', { anything: true }],
      ['window_close', { force: true }],
      ['agent_start', { entry: 'claude', channel: 1 }],
      ['agent_start', { entry: 'e'.repeat(257) }],
      ['agent_send', { agent: 'a', line: 1 }],
      ['agent_send', { agent: 'a'.repeat(129), line: '{}' }],
      ['agent_stop', {}],
      ['agent_settings_set', { settings: '{"run":"sh"}', language: 'en' }],
      ['agent_settings_set', { settings: ['run'], language: 'en' }],
      ['agent_settings_set', { settings: { run: 'x'.repeat(1024 * 1024) }, language: 'en' }],
      ['agent_settings_set', { settings: {}, language: 'e'.repeat(36) }],
      ['bridge_receive', { take: 1 }],
    ] as const
    for (const [command, args] of refused) {
      const body = ['fetch_send', 'publish_site', 'publish_github', 'content_save'].includes(
        command,
      )
        ? new Uint8Array()
        : undefined
      await expect(
        call(app, command, args, body),
        `${command} ${JSON.stringify(args)}`,
      ).rejects.toThrow(/Refused/)
    }
    class Shaped {
      path = '/a'
    }
    await expect(call(app, 'read_file', new Shaped())).rejects.toThrow(/Refused/)
  })

  it('a body is refused where no bytes are taken and required where they are', async () => {
    await expect(call(app, 'read_file', { path: '/a' }, new Uint8Array())).rejects.toThrow(/body/)
    await expect(call(app, 'write_file', { path: '/a' })).rejects.toThrow(/body/)
    await expect(call(app, 'write_file', { path: '/a' }, 'text')).rejects.toThrow(/body/)
    await expect(call(app, 'write_file', { path: '/a' }, [1, 2])).rejects.toThrow(/body/)
    await expect(call(app, 'write_file', { path: '/a' }, new ArrayBuffer(2))).rejects.toThrow(
      /body/,
    )
    await expect(call(app, 'write_file', { path: '/a' }, new Uint8Array(2))).resolves.toEqual([
      'write_file',
      '/a',
      new Uint8Array(2),
    ])
  })

  it('answers a refusal as its own text', async () => {
    await expect(answer(async () => 5)).resolves.toEqual({ ok: 5 })
    await expect(answer(async () => Promise.reject(new Error('cancelled')))).resolves.toEqual({
      error: 'cancelled',
    })
    await expect(answer(async () => Promise.reject('not-found'))).resolves.toEqual({
      error: 'not-found',
    })
  })
})

// the commands the addon serves under their own name (`js_name`), as napi exports them
function addonCommands(): string[] {
  const source = readFileSync(join(__dirname, '../native/node/src/lib.rs'), 'utf8')
  return [...source.matchAll(/js_name = "([a-z0-9_]+)"/g)].map((match) => match[1]!)
}

it("the commands are the addon's exports and Electron's own", () => {
  const exported = addonCommands()
  const served = exported.filter((name) => !name.startsWith('native_'))
  for (const name of served) expect(COMMANDS, name).toHaveProperty(name)
  for (const [name, command] of Object.entries(COMMANDS))
    if (!command.electron) expect(exported, name).toContain(name)
})
