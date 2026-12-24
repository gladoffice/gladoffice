// SPDX-License-Identifier: Apache-2.0
// A project's open files (docs/spec/editors/code-text.md, Project folder, Open files): the panel
// and the assistant's tools change them only here.
import type { PackageDirectory } from '@gladoffice/platform/package-folder'
import { endingOf, withEnding } from '../line-endings'
import {
  changedOnDisk,
  checkName,
  createProjectFile,
  deleteProjectFile,
  joinPath,
  ProjectError,
  readProjectFile,
  renameProjectFile,
  writeProjectFile,
} from './project'

/** One tab. The object stays the same while it is open, whatever its path or text. */
export class OpenFile {
  path = $state('')
  /** the text on disk as last read or written; null for a new file, not written yet */
  saved = $state.raw<string | null>(null)
  text = $state.raw('')

  constructor(path: string, saved: string | null) {
    this.path = path
    this.saved = saved
    this.text = saved ?? ''
  }

  get edited() {
    return this.text !== this.saved
  }
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export class ProjectFiles {
  open = $state.raw<OpenFile[]>([])
  active = $state.raw<OpenFile | null>(null)
  /** what the assistant takes each file to hold: as it last read or staged it */
  private known = new Map<string, string>()
  private last: Promise<unknown> = Promise.resolve()

  constructor(
    readonly root: PackageDirectory,
    /** the user's yes before a save replaces another program's change, or a close drops edits */
    private readonly ask: (about: 'replace' | 'close', path: string) => Promise<boolean>,
  ) {}

  /** Each task on the folder runs after the one before it has ended, failed or not. */
  run<T>(task: () => Promise<T>): Promise<T> {
    const done = this.last.then(task)
    this.last = done.catch(() => {})
    return done
  }

  private find = (path: string) => this.open.find((file) => file.path === path)

  private drop(file: OpenFile) {
    this.open = this.open.filter((other) => other !== file)
    if (this.active === file) this.active = this.open.at(-1) ?? null
  }

  /** Show a file as it is on disk now, or its tab as it stands when that holds edits. */
  show = (path: string) =>
    this.run(async () => {
      this.active = this.find(path) ?? this.active
      const text = await readProjectFile(this.root, path)
      let file = this.find(path)
      if (!file || (!file.edited && file.text !== text)) {
        const fresh = new OpenFile(path, text)
        this.open = file
          ? this.open.map((other) => (other === file ? fresh : other))
          : [...this.open, fresh]
        file = fresh
      }
      this.active = file
    })

  /** Write a file's text; whether that made a new file. */
  save = (file: OpenFile) =>
    this.run(async () => {
      if (!this.open.includes(file) || !file.edited) return false
      const { path, saved } = file
      let { text } = file
      if (saved === null) {
        try {
          await createProjectFile(this.root, path, text)
        } catch (error) {
          // no file had this name: what a failed write leaves there is this tab's own
          if (!(error instanceof ProjectError)) file.saved = ''
          throw error
        }
      } else {
        if (await changedOnDisk(this.root, path, [saved, text])) {
          if (!(await this.ask('replace', path))) return false
          text = file.text
        }
        await writeProjectFile(this.root, path, text)
      }
      file.saved = text
      return saved === null
    })

  close = (file: OpenFile) =>
    this.run(async () => {
      if (file.edited && !(await this.ask('close', file.path))) return
      this.drop(file)
      // the assistant's own edits went with the tab
      if (file.saved === null) this.known.delete(file.path)
      else if (this.known.has(file.path)) this.known.set(file.path, file.saved)
    })

  private assertFree(path: string, except?: string) {
    if (this.open.some((file) => file.path !== except && sameName(file.path, path)))
      throw new ProjectError('exists', path)
  }

  /** A new, empty file in `folder`; its path. */
  create = (folder: string, name: string) =>
    this.run(async () => {
      const path = joinPath(folder, checkName(name))
      this.assertFree(path)
      await createProjectFile(this.root, path, '')
      return path
    })

  rename = (path: string, name: string) =>
    this.run(async () => {
      const target = await renameProjectFile(this.root, path, name, (to) =>
        this.assertFree(to, path),
      )
      const file = this.find(path)
      if (file) file.path = target
      this.known.delete(path)
      return target
    })

  remove = (path: string) =>
    this.run(async () => {
      await deleteProjectFile(this.root, path)
      const file = this.find(path)
      if (file) this.drop(file)
      this.known.delete(path)
    })

  /** The assistant's read: the tab's text, its edits included, else the file's. */
  read = (path: string) =>
    this.run(async () => {
      const text = this.find(path)?.text ?? (await readProjectFile(this.root, path))
      this.known.set(path, text)
      return text.replace(/^\uFEFF/, '')
    })

  /** The assistant's write: an unsaved edit in the file's tab, over the text it read. */
  stage = (path: string, text: string) =>
    this.run(async () => {
      const known = this.known.get(path)
      let file = this.find(path)
      if (file && known !== undefined && known !== file.text)
        throw new ProjectError('changed', path)
      if (!file) {
        file = new OpenFile(path, known ?? (await this.savedText(path)))
        this.open = [...this.open, file]
      }
      const { saved } = file
      file.text =
        saved === null
          ? text
          : (saved.startsWith('\uFEFF') ? '\uFEFF' : '') + withEnding(text, endingOf(saved))
      this.known.set(path, file.text)
      this.active = file
    })

  private async savedText(path: string): Promise<string | null> {
    try {
      return await readProjectFile(this.root, path)
    } catch (error) {
      if (error instanceof ProjectError && error.code === 'missing') return null
      throw error
    }
  }
}
