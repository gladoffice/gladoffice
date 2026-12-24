// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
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
import {
  collapse,
  emptyTree,
  expand,
  isEdited,
  openTab,
  refresh,
  renameTab,
  rows,
  stageTab,
  treeKey,
} from '../src/project/tree'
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
    await expect(createProjectFile(root, '', 'x/y')).rejects.toBeInstanceOf(ProjectError)
  })

  it('reads, writes, creates, renames and deletes files', async () => {
    const node = sample()
    const root = memory(node)
    expect(await readProjectFile(root, 'src/main.ts')).toBe('main')
    await writeProjectFile(root, 'src/main.ts', 'changed')
    expect(await readProjectFile(root, 'src/main.ts')).toBe('changed')
    expect(await createProjectFile(root, 'src', 'new.ts')).toBe('src/new.ts')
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
    await expect(createProjectFile(root, '', 'a.md')).rejects.toMatchObject({ code: 'exists' })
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
    await expect(createProjectFile(root, '', 'B.TS')).rejects.toMatchObject({ code: 'exists' })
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

  it('an open tab shows a dot until it is saved', () => {
    let tabs = openTab([], 'a.md', '# a')
    expect(isEdited(tabs[0]!)).toBe(false)
    tabs = tabs.map((t) => ({ ...t, text: '# b' }))
    expect(isEdited(tabs[0]!)).toBe(true)
    expect(openTab(tabs, 'a.md', 'other')).toBe(tabs)
    tabs = renameTab(tabs, 'a.md', 'c.md').map((t) => ({ ...t, saved: t.text }))
    expect(tabs[0]).toMatchObject({ path: 'c.md' })
    expect(isEdited(tabs[0]!)).toBe(false)
  })
})

describe('staged assistant writes', () => {
  it('a staged new file is a tab with nothing on disk until it is saved', async () => {
    const node = sample()
    const root = memory(node)
    const before = [...node.keys()]
    let tabs = await stageTab(root, [], 'src/new.ts')
    expect(tabs).toEqual([{ path: 'src/new.ts', text: '', saved: null }])
    expect(isEdited(tabs[0]!)).toBe(true)
    expect([...node.keys()]).toEqual(before)
    expect((node.get('src') as Node).has('new.ts')).toBe(false)
    tabs = await stageTab(root, tabs, 'a.md')
    expect(tabs[1]).toEqual({ path: 'a.md', text: '# a', saved: '# a' })
    await expect(stageTab(root, tabs, '../x')).rejects.toMatchObject({ code: 'bad-path' })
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
    const root = memory(sample())
    const staged: [string, string][] = []
    const host = {
      root: () => root,
      text: (p: string) => (p === 'b.ts' ? '\uFEFFunsaved' : undefined),
      stage: async (p: string, t: string) => void staged.push([p, t]),
    }
    const listed = await runProjectTool(host, call('text_list', {}))
    expect(listed.output.split('\n')).toEqual(['lib/', 'src/', 'a.md', 'b.ts'])
    expect(
      (await runProjectTool(host, call('text_project_read', { path: 'src/main.ts' }))).output,
    ).toBe('main')
    expect((await runProjectTool(host, call('text_project_read', { path: 'b.ts' }))).output).toBe(
      'unsaved',
    )
    const wrote = await runProjectTool(
      host,
      call('text_project_write', { path: 'a.md', text: '# b' }),
    )
    expect(wrote).toMatchObject({ mutated: true })
    expect(staged).toEqual([['a.md', '# b']])
    const bad = await runProjectTool(host, call('text_project_read', { path: '../x' }))
    expect(bad).toMatchObject({ isError: true, output: '../x: bad-path' })
    expect(await runProjectTool(undefined, call('text_list', {}))).toMatchObject({ isError: true })
    expect(projectTools().map((t) => t.tool.name)).toEqual(PROJECT_TOOL_NAMES)
  })
})
