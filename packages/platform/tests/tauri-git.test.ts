// SPDX-License-Identifier: Apache-2.0
// The desktop app's git folders over its commands (docs/spec/git-folder.md, Code).
import { expect, it } from 'vitest'
import { tauriPlatformOptions } from '../src/tauri'
import { tauriGitFolder, unframeFiles } from '../src/tauri-git'

const frame = (files: [string, string][]) => {
  const out: number[] = []
  const u32 = (value: number) =>
    out.push(value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24)
  for (const [name, text] of files) {
    const n = new TextEncoder().encode(name)
    const b = new TextEncoder().encode(text)
    u32(n.length)
    out.push(...n)
    u32(b.length)
    out.push(...b)
  }
  return Uint8Array.from(out).buffer
}

it('a version comes back as its files, a single file under the empty name', async () => {
  const files = unframeFiles(
    frame([
      ['text/document.gdt', 'one\n'],
      ['mimetype', 'x'],
    ]),
  )
  expect([...files.keys()]).toEqual(['text/document.gdt', 'mimetype'])
  expect(new TextDecoder().decode(files.get('text/document.gdt'))).toBe('one\n')
  expect([...unframeFiles(frame([['', '<svg/>']])).keys()]).toEqual([''])
  expect(() => unframeFiles(new Uint8Array([5, 0, 0, 0, 97]))).toThrow()

  const calls: unknown[][] = []
  const git = tauriGitFolder(
    async <T>(command: string, args?: unknown, headers?: Record<string, string>) => {
      calls.push(headers ? [command, args, headers] : [command, args])
      return (command === 'git_read' ? frame([['', 'a']]) : null) as T
    },
  )
  // the bytes a save produced go framed as the body, the path and message as headers
  await git.commit('/w/é.svg', 'Save: é.svg', new Map([['', new TextEncoder().encode('a')]]))
  await git.commit('/w/a.svg', 'Start')
  await git.changes('/w/a.svg', new Map([['', new TextEncoder().encode('a')]]))
  await git.setNote('/w/a.svg', 'c0ffee', 'Sent')
  expect((await git.read('/w/a.svg', 'c0ffee')).get('')).toEqual(new TextEncoder().encode('a'))
  expect(calls).toEqual([
    [
      'git_commit',
      new Uint8Array(frame([['', 'a']])),
      { path: '%2Fw%2F%C3%A9.svg', message: 'Save%3A%20%C3%A9.svg' },
    ],
    ['git_commit', new Uint8Array(), { path: '%2Fw%2Fa.svg', message: 'Start' }],
    ['git_changes', new Uint8Array(frame([['', 'a']])), { path: '%2Fw%2Fa.svg' }],
    ['git_set_note', { path: '/w/a.svg', version: 'c0ffee', note: 'Sent' }],
    ['git_read', { path: '/w/a.svg', version: 'c0ffee', entries: null }],
  ])
})

it('the folder dialog starts where the document is', async () => {
  const calls: unknown[][] = []
  const git = tauriGitFolder(async <T>(command: string, args?: unknown) => {
    calls.push([command, args])
    return '/w' as T
  })
  expect(await git.pickFolder('/w/Deck.glad')).toBe('/w')
  expect(calls).toEqual([['pick_folder', { currentPath: '/w/Deck.glad' }]])
})

it('the desktop platform loads the git-folder calls on first use and forwards them', async () => {
  const calls: unknown[][] = []
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
    async invoke(command: string, args: unknown, options?: { headers?: Record<string, string> }) {
      calls.push(options?.headers ? [command, args, options.headers] : [command, args])
      return (command === 'git_folders' ? ['/w'] : null) as unknown
    },
    transformCallback: () => 0,
  }
  try {
    const git = tauriPlatformOptions().gitFolder!
    // every call the native host has, none more
    expect(Object.keys(git).sort()).toEqual(
      Object.keys(tauriGitFolder(async <T>() => null as T)).sort(),
    )
    expect(await git.folders()).toEqual(['/w'])
    await git.commit('/w/a.svg', 'Start')
    expect(await git.folderOf('/w/a.svg')).toBeNull()
    expect(calls).toEqual([
      ['git_folders', undefined],
      ['git_commit', new Uint8Array(), { path: '%2Fw%2Fa.svg', message: 'Start' }],
      ['git_folder_of', { path: '/w/a.svg' }],
    ])
  } finally {
    delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
  }
})
