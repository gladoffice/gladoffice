// SPDX-License-Identifier: Apache-2.0
// The project folder core (docs/spec/editors/code-text.md, Project folder): the editor's panel,
// the in-app assistant and the CLI's `text list` all go through these functions.
import type { PackageDirectory } from '@gladoffice/platform/package-folder'

const HIDDEN_NAMES: readonly string[] = ['.git', 'node_modules']
const LIST_LIMIT = 2000
const READ_LIMIT = 5 * 1024 * 1024

export interface ProjectEntry {
  name: string
  /** relative to the project folder, `/`-separated */
  path: string
  kind: 'file' | 'directory'
  size?: number
}

export interface ProjectListing {
  entries: ProjectEntry[]
  /** entries past the limit, not listed */
  hidden: number
}

type ProjectErrorCode = 'bad-path' | 'exists' | 'missing' | 'too-large' | 'not-text' | 'changed'

export class ProjectError extends Error {
  constructor(
    readonly code: ProjectErrorCode,
    readonly path: string,
  ) {
    super(`${code}: ${path || '(project folder)'}`)
    this.name = 'ProjectError'
  }
}

/** The path's parts; refused when it could reach outside the folder. `''` is the folder. */
function pathParts(path: string): string[] {
  if (path === '') return []
  const parts = path.split('/')
  if (path.includes('\\') || parts.some((p) => p === '' || p === '.' || p === '..'))
    throw new ProjectError('bad-path', path)
  return parts
}

/** A new file's name: one path part, no separators. */
export function checkName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed || trimmed.includes('/')) throw new ProjectError('bad-path', name)
  pathParts(trimmed)
  return trimmed
}

export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

async function folderAt(
  root: PackageDirectory,
  parts: string[],
  create = false,
): Promise<PackageDirectory> {
  let dir = root
  for (const part of parts) {
    try {
      dir = await dir.directory(part, create)
    } catch (error) {
      if (create) throw error
      throw new ProjectError('missing', parts.join('/'))
    }
  }
  return dir
}

async function parentAndName(root: PackageDirectory, path: string, create = false) {
  const parts = pathParts(path)
  if (!parts.length) throw new ProjectError('bad-path', path)
  return { dir: await folderAt(root, parts.slice(0, -1), create), name: parts.at(-1)! }
}

const byKindThenName = (a: ProjectEntry, b: ProjectEntry) =>
  a.kind === b.kind ? a.name.localeCompare(b.name, 'en') : a.kind === 'directory' ? -1 : 1

/** One folder's entries, folders first; hidden names, links and odd entries left out. */
export async function listProject(
  root: PackageDirectory,
  folder = '',
  options: { limit?: number; hidden?: readonly string[] } = {},
): Promise<ProjectListing> {
  const limit = options.limit ?? LIST_LIMIT
  const hiddenNames = options.hidden ?? HIDDEN_NAMES
  const dir = await folderAt(root, pathParts(folder))
  const all: ProjectEntry[] = []
  for (const entry of await dir.list()) {
    if (entry.kind === 'other' || hiddenNames.includes(entry.name)) continue
    all.push({
      name: entry.name,
      path: joinPath(folder, entry.name),
      kind: entry.kind,
      ...(entry.size === undefined ? {} : { size: entry.size }),
    })
  }
  all.sort(byKindThenName)
  return { entries: all.slice(0, limit), hidden: Math.max(0, all.length - limit) }
}

/** Whether an entry other than `except` has this name in any case: on Windows and macOS such
 * a name is that entry, so a write would go over it. */
async function exists(dir: PackageDirectory, name: string, except?: string): Promise<boolean> {
  const wanted = name.toLowerCase()
  return (await dir.list()).some(
    (entry) => entry.name !== except && entry.name.toLowerCase() === wanted,
  )
}

/** A file's text: UTF-8, no NUL, at most `READ_LIMIT` bytes. A byte-order mark stays in it. */
export async function readProjectFile(root: PackageDirectory, path: string): Promise<string> {
  const { dir, name } = await parentAndName(root, path)
  let bytes: Uint8Array
  try {
    bytes = await dir.read(name, READ_LIMIT)
  } catch {
    // the platform refuses past the limit without saying so in a typed way
    throw new ProjectError((await exists(dir, name)) ? 'too-large' : 'missing', path)
  }
  if (bytes.length > READ_LIMIT) throw new ProjectError('too-large', path)
  if (bytes.includes(0)) throw new ProjectError('not-text', path)
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new ProjectError('not-text', path)
  }
}

/** Whether the file now holds none of the `known` texts, so a save would lose another program's
 * change (docs/spec/shell.md, A file changed on disk); one no longer there is written anew. */
export async function changedOnDisk(
  root: PackageDirectory,
  path: string,
  known: string[],
): Promise<boolean> {
  try {
    return !known.includes(await readProjectFile(root, path))
  } catch (error) {
    if (error instanceof ProjectError) return error.code !== 'missing'
    throw error
  }
}

/** The folders on the way are made when they are not there. */
export async function writeProjectFile(
  root: PackageDirectory,
  path: string,
  text: string,
): Promise<void> {
  const { dir, name } = await parentAndName(root, path, true)
  await dir.write(name, new TextEncoder().encode(text))
}

/** A new file; a write that fails leaves no empty one behind. */
export async function createProjectFile(
  root: PackageDirectory,
  path: string,
  text: string,
): Promise<void> {
  const { dir, name } = await parentAndName(root, path, true)
  if (await exists(dir, name)) throw new ProjectError('exists', path)
  try {
    await dir.write(name, new TextEncoder().encode(text))
  } catch (error) {
    const left = await dir.read(name).catch(() => undefined)
    if (left?.length === 0) await dir.remove(name, 'file').catch(() => {})
    throw error
  }
}

/** The file under a new name in its folder (written, then the old one removed); its path. */
export async function renameProjectFile(
  root: PackageDirectory,
  path: string,
  newName: string,
  /** throws when the new path is taken by something not on disk yet */
  assertFree: (path: string) => void = () => {},
): Promise<string> {
  const { dir, name } = await parentAndName(root, path)
  const leaf = checkName(newName)
  const target = joinPath(parentOf(path), leaf)
  if (leaf === name) return path
  assertFree(target)
  if (await exists(dir, leaf, name)) throw new ProjectError('exists', target)
  const bytes = await dir.read(name)
  if (leaf.toLowerCase() === name.toLowerCase()) {
    // on Windows and macOS both names are one file: writing the new one and removing the old
    // would remove it. The bytes go through a name of their own, which stays if a step fails
    // (no leading dot: the desktop app writes no hidden file).
    const temporary = `${leaf}.renaming-${Date.now()}`
    await dir.write(temporary, bytes)
    await dir.remove(name, 'file')
    await dir.write(leaf, bytes)
    await dir.remove(temporary, 'file')
    return target
  }
  await dir.write(leaf, bytes)
  await dir.remove(name, 'file')
  return target
}

export async function deleteProjectFile(root: PackageDirectory, path: string): Promise<void> {
  const { dir, name } = await parentAndName(root, path)
  await dir.remove(name, 'file')
}
