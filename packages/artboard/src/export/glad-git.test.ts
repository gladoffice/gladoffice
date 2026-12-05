// SPDX-License-Identifier: Apache-2.0
// A .glad folder in git (docs/spec/editors/design.md, The .glad file, Git-friendly): two
// branches edit one document, plain `git merge` joins them, and a clean merge always reads
// with the real reader.
// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  readPackageFolder,
  writePackageFolder,
  type PackageDirectory,
} from '@gladoffice/platform/package-folder'
// the format the shell's table gives a `.glad` folder save
import { gladEntries, gladFolderFormat, readGladEntries } from './glad-package'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import type { ArtboardDocument } from '../types'

const hasGit = spawnSync('git', ['--version']).status === 0
const root = mkdtempSync(join(tmpdir(), 'glad-git-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** a folder on disk as the package folder IO uses it */
function fsFolder(path: string): PackageDirectory {
  return {
    name: path,
    async list() {
      return readdirSync(path, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        kind: entry.isDirectory() ? ('directory' as const) : ('file' as const),
      }))
    },
    async read(name) {
      return new Uint8Array(readFileSync(join(path, name)))
    },
    async write(name, bytes) {
      writeFileSync(join(path, name), bytes)
    },
    async remove(name) {
      rmSync(join(path, name), { recursive: true, force: true })
    },
    async directory(name, create = false) {
      if (create) mkdirSync(join(path, name), { recursive: true })
      return fsFolder(join(path, name))
    },
  }
}

const svg = (fill: string) =>
  `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg"><rect fill="${fill}"/></svg>`)}`

function base(): ArtboardDocument {
  const doc = createDocument({ name: 'Merge', width: 800, height: 600 })
  doc.kind = 'deck'
  doc.pages.push(createPage())
  for (const page of doc.pages)
    page.elements.push(
      createText({ text: 'Title', fontSize: 48 }),
      createShape({ x: 10, fill: '#111111' }),
      createText({ text: 'Body', fontSize: 20, y: 200 }),
    )
  return doc
}

/** a repository whose `main` holds `doc` as `deck.glad/`, and two branches made by `a`
 * and `b`; merges `b` into `a` and gives the merged document, or null on a conflict */
async function merge(
  name: string,
  a: (doc: ArtboardDocument) => void,
  b: (doc: ArtboardDocument) => void,
): Promise<ArtboardDocument | null> {
  const repo = join(root, name)
  mkdirSync(repo)
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: repo,
      stdio: 'pipe',
    })
  git('init', '-q', '-b', 'main')
  mkdirSync(join(repo, 'deck.glad'))
  const folder = fsFolder(join(repo, 'deck.glad'))
  const doc = base()
  const commit = async (edit: (d: ArtboardDocument) => void, branch: string) => {
    git('checkout', '-q', '-b', branch, 'main')
    // each branch edits the document as read back from the folder, as the app would
    const current = await readGladEntries(await readPackageFolder(folder))
    edit(current)
    await writePackageFolder(folder, await gladEntries(current), undefined, gladFolderFormat)
    git('add', '-A')
    git('commit', '-q', '-m', branch)
  }
  await writePackageFolder(folder, await gladEntries(doc), undefined, gladFolderFormat)
  git('add', '-A')
  git('commit', '-q', '-m', 'base')
  await commit(a, 'a')
  await commit(b, 'b')
  git('checkout', '-q', 'a')
  const merged = spawnSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'merge', '-q', '--no-edit', 'b'],
    {
      cwd: repo,
    },
  )
  if (merged.status !== 0) return null
  return readGladEntries(await readPackageFolder(folder))
}

const texts = (doc: ArtboardDocument, page: number) =>
  doc.pages[page]!.elements.flatMap((el) => (el.type === 'text' ? [el.text] : []))

describe.skipIf(!hasGit)('.glad folder in git', () => {
  it('git merges two branches that add elements to different pages', async () => {
    const doc = await merge(
      'pages',
      (d) => void d.pages[0]!.elements.push(createText({ text: 'from a' })),
      (d) => void d.pages[1]!.elements.push(createText({ text: 'from b' })),
    )
    expect(doc).not.toBeNull()
    expect(texts(doc!, 0)).toContain('from a')
    expect(texts(doc!, 1)).toContain('from b')
  })

  it('git merges two branches that change different elements of one page', async () => {
    const doc = await merge(
      'elements',
      (d) => void Object.assign(d.pages[0]!.elements[0]!, { text: 'Title from a' }),
      (d) => void Object.assign(d.pages[0]!.elements[2]!, { fontSize: 22 }),
    )
    expect(doc).not.toBeNull()
    const [title, , body] = doc!.pages[0]!.elements as { text?: string; fontSize?: number }[]
    expect(title!.text).toBe('Title from a')
    expect(body!.fontSize).toBe(22)
  })

  it('git merges two branches that add different media', async () => {
    const doc = await merge(
      'media',
      (d) => void d.pages[0]!.elements.push(createImage({ src: svg('#aa0000') })),
      (d) => void d.pages[1]!.elements.push(createImage({ src: svg('#00aa00') })),
    )
    expect(doc).not.toBeNull()
    const srcs = doc!.pages.flatMap((p) =>
      p.elements.flatMap((el) => (el.type === 'image' ? [el.src] : [])),
    )
    expect(srcs).toEqual([svg('#aa0000'), svg('#00aa00')])
  })

  it('two branches that both add a page or an element at the same place conflict, never merge into a broken file', async () => {
    expect(
      await merge(
        'same-page',
        (d) => void d.pages[0]!.elements.push(createText({ text: 'from a' })),
        (d) => void d.pages[0]!.elements.push(createText({ text: 'from b' })),
      ),
    ).toBeNull()
    expect(
      await merge(
        'both-pages',
        (d) => void d.pages.push(createPage('#eeeeee')),
        (d) => void d.pages.push(createPage('#dddddd')),
      ),
    ).toBeNull()
  })

  it('git merges a branch that moves a page with one that edits that page', async () => {
    const doc = await merge(
      'move-and-edit',
      (d) => void d.pages.reverse(),
      (d) => void Object.assign(d.pages[1]!.elements[0]!, { text: 'Edited on b' }),
    )
    expect(doc).not.toBeNull()
    expect(texts(doc!, 0)).toContain('Edited on b')
    expect(texts(doc!, 1)).not.toContain('Edited on b')
  })

  it('a clean merge always reads with the real reader', async () => {
    // a rename on one branch and a new page on the other: different lines of one file
    const doc = await merge(
      'name-and-page',
      (d) => void (d.name = 'Renamed'),
      (d) => void d.pages.push(createPage('#eeeeee')),
    )
    expect(doc).not.toBeNull()
    expect(doc!.name).toBe('Renamed')
    expect(doc!.pages).toHaveLength(3)
  })
})
