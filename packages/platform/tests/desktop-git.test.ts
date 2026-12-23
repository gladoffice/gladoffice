// SPDX-License-Identifier: Apache-2.0
// The desktop app's git folders over its commands (docs/spec/git-folder.md, Code).
import { expect, it } from 'vitest'
import { desktopPlatformOptions } from '../src/desktop'
import { desktopGitFolder, unframeFiles } from '../src/desktop-git'
import './doc-format'
import { fakeElectron, removeFakeElectron } from './fake-electron'

const noFolder = async () => {
  throw new Error('no folder here')
}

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
  const git = desktopGitFolder(async <T>(command: string, args?: unknown, body?: Uint8Array) => {
    calls.push(body ? [command, args, body] : [command, args])
    return (command === 'git_read' ? frame([['', 'a']]) : null) as T
  }, noFolder)
  // the bytes a save produced go framed as the raw body
  await git.commit('/w/é.svg', 'Save: é.svg', new Map([['', new TextEncoder().encode('a')]]))
  await git.commit('/w/a.svg', 'Start')
  await git.changes('/w/a.svg', new Map([['', new TextEncoder().encode('a')]]))
  await git.setNote('/w/a.svg', 'c0ffee', 'Sent')
  expect((await git.read('/w/a.svg', 'c0ffee')).get('')).toEqual(new TextEncoder().encode('a'))
  expect(calls).toEqual([
    [
      'git_commit',
      { path: '/w/é.svg', message: 'Save: é.svg' },
      new Uint8Array(frame([['', 'a']])),
    ],
    ['git_commit', { path: '/w/a.svg', message: 'Start', entries: null }, new Uint8Array()],
    ['git_changes', { path: '/w/a.svg' }, new Uint8Array(frame([['', 'a']]))],
    ['git_set_note', { path: '/w/a.svg', version: 'c0ffee', note: 'Sent' }],
    ['git_read', { path: '/w/a.svg', version: 'c0ffee', entries: null }],
  ])
})

it("turning on names the files a package folder's format lists", async () => {
  const files: Record<string, string> = {
    '/w/a.gladdoc/mimetype': 'application/vnd.gladoffice.document+zip',
    '/w/a.gladdoc/document.json': '{"parts":[]}',
    '/w/a.gladdoc/media/0123456789abcdef.png': 'a photo',
    '/w/a.gladdoc/Thumbs.db': 'the system’s',
    '/w/a.gladdoc/old.bak': 'a copy',
    '/w/broken.gladdoc/mimetype': 'application/vnd.gladoffice.document+zip',
    '/w/broken.gladdoc/old.bak': 'a copy',
    '/w/a.svg': '<svg/>',
  }
  const enabled: unknown[] = []
  let first: string[] | undefined
  fakeElectron((command, args) => {
    const { path } = args as { path: string }
    if (command === 'git_folder_enable') return void enabled.push(args)
    if (command === 'git_commit') return void (first = (args as { entries: string[] }).entries)
    if (command === 'read_file') return new TextEncoder().encode(files[path]!).buffer
    if (command !== 'list_dir') throw new Error(command)
    const below = Object.keys(files).filter((name) => name.startsWith(`${path}/`))
    if (!below.length) throw new Error('not a folder')
    const names = below.map((name) => name.slice(path.length + 1).split('/'))
    return [...new Map(names.map(([name, inner]) => [name, inner]))].map(([name, inner]) => ({
      name,
      kind: inner ? 'directory' : 'file',
      ...(inner ? {} : { size: files[`${path}/${name}`]!.length }),
    }))
  })
  try {
    const git = desktopPlatformOptions().gitFolder!
    for (const name of ['a.gladdoc', 'broken.gladdoc', 'a.svg'])
      await git.enable('/w', `/w/${name}`)
    // the first version is asked for the same files
    await git.commit('/w/a.gladdoc', 'Start')
    expect(first).toEqual(['mimetype', 'document.json', 'media/0123456789abcdef.png'])
    expect(enabled).toEqual([
      {
        folder: '/w',
        document: '/w/a.gladdoc',
        entries: ['mimetype', 'document.json', 'media/0123456789abcdef.png'],
      },
      // no package its format reads, and a single file: the native side counts every file
      { folder: '/w', document: '/w/broken.gladdoc', entries: null },
      { folder: '/w', document: '/w/a.svg', entries: null },
    ])
  } finally {
    removeFakeElectron()
  }
})

it('the folder dialog starts where the document is', async () => {
  const calls: unknown[][] = []
  const git = desktopGitFolder(async <T>(command: string, args?: unknown) => {
    calls.push([command, args])
    return '/w' as T
  }, noFolder)
  expect(await git.pickFolder('/w/Deck.glad')).toBe('/w')
  expect(calls).toEqual([['pick_folder', { currentPath: '/w/Deck.glad' }]])
})

it('the desktop platform loads the git-folder calls on first use and forwards them', async () => {
  const calls: unknown[][] = []
  fakeElectron((command, args, body) => {
    // turning on looks into the document's folder first: this one is a file
    if (command === 'list_dir') throw new Error('not a folder')
    calls.push(body ? [command, args, body] : [command, args])
    return command === 'git_folders' ? ['/w'] : null
  })
  try {
    const git = desktopPlatformOptions().gitFolder!
    // every call the native host has, none more
    expect(Object.keys(git).sort()).toEqual(
      Object.keys(desktopGitFolder(async <T>() => null as T, noFolder)).sort(),
    )
    expect(await git.folders()).toEqual(['/w'])
    await git.commit('/w/a.svg', 'Start')
    expect(await git.folderOf('/w/a.svg')).toBeNull()
    expect(calls).toEqual([
      ['git_folders', undefined],
      ['git_commit', { path: '/w/a.svg', message: 'Start', entries: null }, new Uint8Array()],
      ['git_folder_of', { path: '/w/a.svg' }],
    ])
  } finally {
    removeFakeElectron()
  }
})
