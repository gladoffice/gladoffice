// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { PackageDirectory, PackageEntry } from '@gladoffice/platform/package-folder'
import {
  changedOnDisk,
  createProjectFile,
  deleteProjectFile,
  listProject,
  ProjectError,
  readProjectFile,
  renameProjectFile,
  writeProjectFile,
} from '../src/project/project'
import { collapse, emptyTree, expand, refresh, rows, treeKey } from '../src/project/tree'
import { ProjectFiles } from '../src/project/files.svelte'
import { PROJECT_TOOL_NAMES, projectTools, runProjectTool } from '../src/project/agent'

type Node = Map<string, Node | Uint8Array | 'link'>
const isBytes = (v: unknown): v is Uint8Array => ArrayBuffer.isView(v)

/** `caseless`: names match whatever their case, and a write keeps the old name's case, as on
 * Windows and macOS */
function memory(node: Node, name = 'project', caseless = false): PackageDirectory {
  const key = (n: string) =>
    (caseless && [...node.keys()].find((k) => k.toLowerCase() === n.toLowerCase())) || n
  return {
    name,
    async list() {
      return [...node].map(([n, v]): PackageEntry => {
        if (v === 'link') return { name: n, kind: 'other' }
        // jsdom's Uint8Array is not Node's, which TextEncoder makes
        return isBytes(v)
          ? { name: n, kind: 'file', size: v.length }
          : { name: n, kind: 'directory' }
      })
    },
    async read(n, max) {
      const v = node.get(key(n))
      if (!isBytes(v)) throw new Error(`no file ${n}`)
      if (max !== undefined && v.length > max) throw new Error('too large')
      return v
    },
    async write(n, bytes) {
      node.set(key(n), bytes.slice())
    },
    async remove(n, kind) {
      const v = node.get(key(n))
      if (kind === 'file' ? isBytes(v) : v instanceof Map && !v.size) node.delete(key(n))
    },
    async directory(n, create) {
      let v = node.get(key(n))
      if (!v && create) node.set(n, (v = new Map()))
      if (!(v instanceof Map)) throw new Error(`no folder ${n}`)
      return memory(v, n, caseless)
    },
  }
}

const yes = async () => true
const text = (s: string) => new TextEncoder().encode(s)
const sample = (): Node =>
  new Map<string, Node | Uint8Array | 'link'>([
    ['b.ts', text('b')],
    ['a.md', text('# a')],
    ['src', new Map([['main.ts', text('main')]])],
    ['.git', new Map()],
    ['node_modules', new Map()],
    ['lib', new Map()],
    ['up', 'link'],
  ])

describe('project folder core', () => {
  it('lists folders first and hides .git and node_modules', async () => {
    const listing = await listProject(memory(sample()))
    expect(listing.entries.map((e) => e.path)).toEqual(['lib', 'src', 'a.md', 'b.ts'])
    expect(listing.hidden).toBe(0)
    expect((await listProject(memory(sample()), 'src')).entries).toEqual([
      { name: 'main.ts', path: 'src/main.ts', kind: 'file', size: 4 },
    ])
  })

  it('caps a large folder and says how many are hidden', async () => {
    const node: Node = new Map()
    for (let i = 0; i < 25; i++) node.set(`f${String(i).padStart(2, '0')}.txt`, text(''))
    const listing = await listProject(memory(node), '', { limit: 10 })
    expect(listing.entries).toHaveLength(10)
    expect(listing.hidden).toBe(15)
  })

  it('refuses paths that leave the folder', async () => {
    const root = memory(sample())
    for (const path of ['../x', 'src/../../x', '/etc/passwd', 'src//main.ts', './a.md', 'a\\b'])
      await expect(readProjectFile(root, path)).rejects.toMatchObject({ code: 'bad-path' })
    await expect(new ProjectFiles(root, yes).create('', 'x/y')).rejects.toBeInstanceOf(ProjectError)
  })

  it('reads, writes, creates, renames and deletes files', async () => {
    const node = sample()
    const root = memory(node)
    expect(await readProjectFile(root, 'src/main.ts')).toBe('main')
    await writeProjectFile(root, 'src/main.ts', 'changed')
    expect(await readProjectFile(root, 'src/main.ts')).toBe('changed')
    await createProjectFile(root, 'src/new.ts', '')
    expect(await readProjectFile(root, 'src/new.ts')).toBe('')
    expect(await renameProjectFile(root, 'src/new.ts', 'renamed.ts')).toBe('src/renamed.ts')
    await expect(readProjectFile(root, 'src/new.ts')).rejects.toMatchObject({ code: 'missing' })
    await deleteProjectFile(root, 'src/renamed.ts')
    expect((await listProject(root, 'src')).entries.map((e) => e.name)).toEqual(['main.ts'])
    node.set('bin', new Uint8Array([1, 0, 2]))
    await expect(readProjectFile(root, 'bin')).rejects.toMatchObject({ code: 'not-text' })
    node.set('latin1', new Uint8Array([0xe9]))
    await expect(readProjectFile(root, 'latin1')).rejects.toMatchObject({ code: 'not-text' })
  })

  it('a file another program changed is found before a save, its own text and a missing file are not', async () => {
    const node = sample()
    const root = memory(node)
    expect(await changedOnDisk(root, 'a.md', ['# a', '# mine'])).toBe(false)
    node.set('a.md', text('# mine'))
    expect(await changedOnDisk(root, 'a.md', ['# a', '# mine'])).toBe(false)
    node.set('a.md', text('# theirs'))
    expect(await changedOnDisk(root, 'a.md', ['# a', '# mine'])).toBe(true)
    node.set('a.md', new Uint8Array([0]))
    expect(await changedOnDisk(root, 'a.md', ['# a', '# mine'])).toBe(true)
    node.delete('a.md')
    expect(await changedOnDisk(root, 'a.md', ['# a', '# mine'])).toBe(false)
  })

  it('a byte-order mark stays in the text', async () => {
    const root = memory(new Map([['bom.txt', new Uint8Array([0xef, 0xbb, 0xbf, 0x61])]]))
    expect(await readProjectFile(root, 'bom.txt')).toBe('\uFEFFa')
  })

  it('refuses to create or rename over an existing file', async () => {
    const root = memory(sample())
    await expect(createProjectFile(root, 'a.md', '')).rejects.toMatchObject({ code: 'exists' })
    await expect(renameProjectFile(root, 'a.md', 'b.ts')).rejects.toMatchObject({ code: 'exists' })
    expect(await readProjectFile(root, 'a.md')).toBe('# a')
  })
})

describe('project folder on a case-insensitive file system', () => {
  it('a case-only rename keeps the file on a case-insensitive file system', async () => {
    const node = sample()
    const root = memory(node, 'project', true)
    expect(await renameProjectFile(root, 'a.md', 'A.md')).toBe('A.md')
    expect([...node.keys()].filter((k) => k.toLowerCase() === 'a.md')).toEqual(['A.md'])
    expect(await readProjectFile(root, 'A.md')).toBe('# a')
    // another file whose name differs only in case is not written over
    await expect(renameProjectFile(root, 'b.ts', 'A.MD')).rejects.toMatchObject({
      code: 'exists',
    })
    await expect(createProjectFile(root, 'B.TS', '')).rejects.toMatchObject({ code: 'exists' })
    expect(await readProjectFile(root, 'A.md')).toBe('# a')
  })
})

describe('project panel model', () => {
  it('the tree expands lazily and keeps expanded folders on refresh', async () => {
    const node = sample()
    const root = memory(node)
    const tree = emptyTree()
    await expand(root, tree, '')
    expect(tree.listings.has('src')).toBe(false)
    expect(rows(tree).map((r) => r.entry.path)).toEqual(['lib', 'src', 'a.md', 'b.ts'])
    await expand(root, tree, 'src')
    expect(rows(tree).map((r) => [r.entry.path, r.depth])).toEqual([
      ['lib', 0],
      ['src', 0],
      ['src/main.ts', 1],
      ['a.md', 0],
      ['b.ts', 0],
    ])
    ;(node.get('src') as Node).set('extra.ts', text(''))
    await refresh(root, tree)
    expect(rows(tree).map((r) => r.entry.path)).toContain('src/extra.ts')
    node.delete('src')
    await refresh(root, tree)
    expect(tree.expanded.has('src')).toBe(false)
    await expand(root, tree, 'lib')
    collapse(tree, 'lib')
    expect(rows(tree).find((r) => r.entry.path === 'lib')?.expanded).toBe(false)
  })
})

/** a project of open files; `answers` counts the questions */
function project(node: Node) {
  const ask = vi.fn(yes)
  const root = memory(node)
  return { node, root, ask, files: new ProjectFiles(root, ask) }
}
const read = (node: Node, name: string) => new TextDecoder().decode(node.get(name) as Uint8Array)

describe('open project files', () => {
  it('an open tab shows a dot until it is saved', async () => {
    const { files, node } = project(sample())
    await files.show('a.md')
    const file = files.active!
    expect(file.edited).toBe(false)
    file.text = '# b'
    expect(file.edited).toBe(true)
    await files.show('a.md')
    expect(files.open).toEqual([file])
    await files.save(file)
    expect(file.edited).toBe(false)
    expect(read(node, 'a.md')).toBe('# b')
  })

  it('text typed while the assistant opens another file stays unsaved', async () => {
    const { files } = project(sample())
    await files.show('a.md')
    const typed = files.active!
    await files.read('b.ts')
    const staged = files.stage('b.ts', 'B')
    typed.text = '# a typed'
    await staged
    expect(files.open.map((file) => [file.path, file.text, file.edited])).toEqual([
      ['a.md', '# a typed', true],
      ['b.ts', 'B', true],
    ])
  })

  it('a staged new file is a tab with nothing on disk until it is saved', async () => {
    const { files, node } = project(sample())
    const before = [...node.keys()]
    await files.stage('src/deep/new.ts', 'x')
    expect(files.active).toMatchObject({ path: 'src/deep/new.ts', saved: null, edited: true })
    expect([...node.keys()]).toEqual(before)
    expect((node.get('src') as Node).has('deep')).toBe(false)
    // its folder is made with it
    expect(await files.save(files.active!)).toBe(true)
    expect(await files.read('src/deep/new.ts')).toBe('x')
    await expect(files.stage('../x', '')).rejects.toMatchObject({ code: 'bad-path' })
  })

  it('a change after the assistant’s write is asked about', async () => {
    const { files, node, ask } = project(sample())
    await files.read('a.md')
    await files.stage('a.md', '# mine')
    node.set('a.md', text('# theirs'))
    ask.mockResolvedValueOnce(false)
    await files.save(files.active!)
    expect(ask).toHaveBeenCalledExactlyOnceWith('replace', 'a.md')
    expect(read(node, 'a.md')).toBe('# theirs')
    expect(files.active!.edited).toBe(true)
  })

  it('the assistant’s write is refused over text it has not read', async () => {
    const { files } = project(sample())
    // never read, with and without the user's typing
    await expect(files.stage('a.md', '# mine')).rejects.toMatchObject({ code: 'changed' })
    await files.show('a.md')
    files.active!.text = '# typed'
    await expect(files.stage('a.md', '# mine')).rejects.toMatchObject({ code: 'changed' })
  })

  it('the assistant’s write is refused over what the user saved and closed, or another program wrote', async () => {
    const { files, node } = project(sample())
    await files.show('a.md')
    await files.read('a.md')
    files.active!.text = '# saved'
    await files.save(files.active!)
    await files.close(files.active!)
    await expect(files.stage('a.md', '# mine')).rejects.toMatchObject({ code: 'changed' })
    // read, then changed by another program
    await files.read('a.md')
    node.set('a.md', text('# theirs'))
    await expect(files.stage('a.md', '# mine')).rejects.toMatchObject({ code: 'changed' })
    expect(files.open).toEqual([])
  })

  it('the assistant writes again over its own text, until its tab closes unsaved', async () => {
    const { files } = project(sample())
    await files.show('a.md')
    await files.read('a.md')
    files.active!.text = '# typed'
    await expect(files.stage('a.md', '# mine')).rejects.toMatchObject({ code: 'changed' })
    expect(files.active!.text).toBe('# typed')
    expect(await files.read('a.md')).toBe('# typed')
    await files.stage('a.md', '# mine')
    await files.stage('a.md', '# mine again')
    expect(files.active!.text).toBe('# mine again')
    // its own unsaved write went with the tab
    await files.close(files.active!)
    await expect(files.stage('a.md', '# mine again')).rejects.toMatchObject({ code: 'changed' })
  })

  it('a failed first save leaves no file, and the next one writes it', async () => {
    const { files, node, root } = project(sample())
    const write = root.write
    // a browser makes the file before it writes
    root.write = async (name) => {
      node.set(name, new Uint8Array())
      throw new Error('disk full')
    }
    await files.stage('new.ts', 'x')
    await expect(files.save(files.active!)).rejects.toThrow('disk full')
    expect(node.has('new.ts')).toBe(false)
    expect(files.active!.edited).toBe(true)
    root.write = write
    // still told as a new file, so the tree lists its folder again
    expect(await files.save(files.active!)).toBe(true)
    expect(read(node, 'new.ts')).toBe('x')
  })

  it('a file deleted during its save stays deleted', async () => {
    const { files, node, root } = project(sample())
    await files.show('a.md')
    files.active!.text = '# b'
    let go!: () => void
    const gate = new Promise<void>((resolve) => (go = resolve))
    const write = root.write
    root.write = async (...args) => (await gate, write(...args))
    const saved = files.save(files.active!)
    const removed = files.remove('a.md')
    go()
    await Promise.all([saved, removed])
    expect(node.has('a.md')).toBe(false)
    expect(files.open).toEqual([])
  })

  it('a rename keeps the open file and refuses the name of a tab not on disk yet', async () => {
    const { files, node } = project(sample())
    await files.show('a.md')
    const file = files.active!
    file.text = '# typed'
    await files.stage('new.md', 'x')
    await expect(files.rename('a.md', 'NEW.md')).rejects.toMatchObject({ code: 'exists' })
    await expect(files.create('', 'new.md')).rejects.toMatchObject({ code: 'exists' })
    expect(node.has('a.md')).toBe(true)
    expect(await files.rename('a.md', 'c.md')).toBe('c.md')
    expect(files.open[0]).toBe(file)
    expect(file).toMatchObject({ path: 'c.md', text: '# typed', saved: '# a' })
  })
})

describe('project tree keys', () => {
  it('arrow keys, Enter, F2 and Delete follow the tree pattern', async () => {
    const root = memory(sample())
    const tree = emptyTree()
    await expand(root, tree, '')
    await expand(root, tree, 'src')
    const shown = rows(tree) // lib, src, src/main.ts, a.md, b.ts
    expect(treeKey(shown, null, 'ArrowDown')).toEqual({ do: 'select', path: 'lib' })
    expect(treeKey(shown, 'lib', 'ArrowDown')).toEqual({ do: 'select', path: 'src' })
    expect(treeKey(shown, 'lib', 'ArrowUp')).toEqual({ do: 'select', path: 'lib' })
    expect(treeKey(shown, 'lib', 'ArrowRight')).toEqual({ do: 'expand', path: 'lib' })
    expect(treeKey(shown, 'src', 'ArrowRight')).toEqual({ do: 'select', path: 'src/main.ts' })
    expect(treeKey(shown, 'src', 'ArrowLeft')).toEqual({ do: 'collapse', path: 'src' })
    expect(treeKey(shown, 'src/main.ts', 'ArrowLeft')).toEqual({ do: 'select', path: 'src' })
    expect(treeKey(shown, 'a.md', 'End')).toEqual({ do: 'select', path: 'b.ts' })
    expect(treeKey(shown, 'b.ts', 'Home')).toEqual({ do: 'select', path: 'lib' })
    expect(treeKey(shown, 'a.md', 'Enter')).toEqual({ do: 'activate', path: 'a.md' })
    expect(treeKey(shown, 'a.md', 'F2')).toEqual({ do: 'rename', path: 'a.md' })
    expect(treeKey(shown, 'a.md', 'Delete')).toEqual({ do: 'delete', path: 'a.md' })
    expect(treeKey(shown, 'src', 'Delete')).toBeNull()
    expect(treeKey(shown, 'a.md', 'x')).toBeNull()
  })
})

describe('project assistant tools', () => {
  const call = (name: string, input: Record<string, unknown>) => ({ id: '1', name, input })

  it('the assistant lists, reads and stages writes in the open project', async () => {
    const { files, node } = project(sample())
    const host = { project: () => files }
    node.set('.env', text('SECRET'))
    const listed = await runProjectTool(host, call('text_list', {}))
    expect(listed.output.split('\n')).toEqual(['lib/', 'src/', 'a.md', 'b.ts'])
    expect(
      (await runProjectTool(host, call('text_project_read', { path: 'src/main.ts' }))).output,
    ).toBe('main')
    await runProjectTool(host, call('text_project_read', { path: 'a.md' }))
    const wrote = await runProjectTool(
      host,
      call('text_project_write', { path: 'a.md', text: '# b' }),
    )
    expect(wrote).toMatchObject({ mutated: true })
    expect(files.active).toMatchObject({ path: 'a.md', text: '# b', edited: true })
    files.active!.text = '# typed'
    const stale = await runProjectTool(
      host,
      call('text_project_write', { path: 'a.md', text: '# c' }),
    )
    expect(stale).toMatchObject({
      isError: true,
      output: 'a.md: not the text you last read; read it, then write',
    })
    const hidden = [
      call('text_project_read', { path: '.env' }),
      call('text_project_write', { path: 'src/.env', text: '' }),
      call('text_list', { path: '.git' }),
    ]
    for (const refused of hidden)
      expect(await runProjectTool(host, refused)).toMatchObject({
        isError: true,
        output: `${refused.input.path}: bad-path`,
      })
    const bad = await runProjectTool(host, call('text_project_read', { path: '../x' }))
    expect(bad).toMatchObject({ isError: true, output: '../x: bad-path' })
    expect(await runProjectTool(undefined, call('text_list', {}))).toMatchObject({ isError: true })
    expect(projectTools().map((t) => t.tool.name)).toEqual(PROJECT_TOOL_NAMES)
  })
})
