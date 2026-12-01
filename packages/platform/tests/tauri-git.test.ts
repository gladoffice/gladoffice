// SPDX-License-Identifier: Apache-2.0
// The desktop app's git folders over its commands (docs/spec/git-folder.md, Code).
import { expect, it } from 'vitest'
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

  const calls: [string, unknown][] = []
  const git = tauriGitFolder(async <T>(command: string, args?: unknown) => {
    calls.push([command, args])
    return (command === 'git_read' ? frame([['', 'a']]) : null) as T
  })
  await git.commit('/w/a.svg', 'Save: a.svg')
  await git.setNote('/w/a.svg', 'c0ffee', 'Sent')
  expect((await git.read('/w/a.svg', 'c0ffee')).get('')).toEqual(new TextEncoder().encode('a'))
  expect(calls).toEqual([
    ['git_commit', { path: '/w/a.svg', message: 'Save: a.svg', expected: null }],
    ['git_set_note', { path: '/w/a.svg', version: 'c0ffee', note: 'Sent' }],
    ['git_read', { path: '/w/a.svg', version: 'c0ffee', entries: null }],
  ])
})
