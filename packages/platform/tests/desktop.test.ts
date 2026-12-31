// SPDX-License-Identifier: Apache-2.0
// The desktop file bridge: native paths behave like File System Access handles,
// so opening and saving in place use the same platform code as Chromium.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isDirectoryHandle } from '../src/directory-handle'
import { createPlatform } from '../src/platform'
import {
  desktopPickers,
  desktopPlatformOptions,
  droppedFileHandle,
  onDesktopOpen,
  pathHandleStorage,
} from '../src/desktop'
import type { StoredHandle } from '../src/types'
import './doc-format'
import { fakeElectron, removeFakeElectron } from './fake-electron'
import { CloningStorage as MemoryStorage } from './memory-storage'

/** A fake desktop: a dictionary of files and the dialog answers to give. */
function fakeDesktop(
  files: Record<string, string>,
  dialog: { open?: string[]; save?: string | null; folder?: string | null },
  calls: { command: string; args: unknown }[] = [],
) {
  return {
    calls,
    app: fakeElectron((command, args, body) => {
      calls.push({ command, args })
      // Only the app's native commands record the user's choice; the plugin is not allowed.
      if (command === 'pick_open_files') return dialog.open ?? []
      if (command === 'pick_save_file') return dialog.save ?? null
      if (command === 'pick_folder') return dialog.folder ?? null
      // folders: a path is one when a file lies below it (or `make_dir` made it)
      const path = (args as { path?: string } | undefined)?.path ?? ''
      if (command === 'make_dir') return void (files[`${path}/.keep`] = '')
      if (command === 'remove_path') {
        for (const name of Object.keys(files))
          if (name === path || name.startsWith(`${path}/`)) delete files[name]
        return undefined
      }
      if (command === 'list_dir') {
        const entries = new Map<string, string>()
        for (const name of Object.keys(files)) {
          if (!name.startsWith(`${path}/`)) continue
          const [first, ...rest] = name.slice(path.length + 1).split('/')
          entries.set(first!, rest.length ? 'directory' : 'file')
        }
        return [...entries].map(([name, kind]) => ({ name, kind }))
      }
      if (command === 'read_file') {
        const text = files[(args as { path: string }).path]
        if (text === undefined) throw new Error('missing')
        return new TextEncoder().encode(text).buffer
      }
      // what a save checks before writing over a file (gladaudio.md, Versions)
      if (command === 'file_size') {
        const text = files[path]
        return text === undefined ? null : new TextEncoder().encode(text).length
      }
      if (command === 'read_file_range') {
        const { offset, length } = args as { offset: number; length: number }
        const bytes = new TextEncoder().encode(files[path] ?? '')
        return bytes.slice(offset, offset + length).buffer
      }
      if (command === 'write_file') {
        files[path] = new TextDecoder().decode(body)
        return undefined
      }
      throw new Error(`unexpected ${command}`)
    }),
  }
}

afterEach(() => removeFakeElectron())

describe('desktop files', () => {
  it('a save whose file permissions cannot be kept is refused with its own code, the file unchanged', async () => {
    const files = { '/home/me/notes.md': '# Hello' }
    const { app } = fakeDesktop(files, { open: ['/home/me/notes.md'] })
    const answer = app.answer
    // the native refusal (native/core/src/atomic_save.rs, Windows): a stable token, then the text
    app.answer = (command, args, body) => {
      if (command === 'write_file')
        throw "permissions-not-kept: This file's permissions can't be kept — save under another name. (Access is denied.)"
      return answer(command, args, body)
    }
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const [opened] = await platform.files.open({ accept: ['.md'] })
    await expect(
      platform.files.save({ ...opened!, bytes: new TextEncoder().encode('# Changed') }),
    ).rejects.toMatchObject({ code: 'permissions-not-kept' })
    expect(files['/home/me/notes.md']).toBe('# Hello')
  })

  it('a rename moves the file on disk after a save still running, and one that has the name stays', async () => {
    const files: Record<string, string> = {
      '/home/me/notes.md': '# Hello',
      '/home/me/taken.md': 'theirs',
    }
    const { app } = fakeDesktop(files, { open: ['/home/me/notes.md'], save: '/home/me/new.md' })
    const answer = app.answer
    app.answer = (command, args, body) => {
      if (command !== 'rename_file') return answer(command, args, body)
      const { path, name } = args as { path: string; name: string }
      const to = path.replace(/[^/]+$/, name)
      if (to in files) throw 'Cannot rename: File exists'
      files[to] = files[path]!
      delete files[path]
      return to
    }
    const storage = new MemoryStorage()
    const options = { pickers: () => desktopPickers, storage: pathHandleStorage(storage) }
    const platform = createPlatform(options)
    const [opened] = await platform.files.open({ accept: ['.md'] })
    const write = (text: string) => ({ ...opened!, bytes: new TextEncoder().encode(text) })
    const saved = platform.files.save(write('# Changed'))
    expect(await platform.files.rename!(opened!.id, 'plan.md')).toBe('renamed')
    await saved
    expect(files).toEqual({ '/home/me/plan.md': '# Changed', '/home/me/taken.md': 'theirs' })
    expect(platform.files.path!(opened!.id)).toBe('/home/me/plan.md')
    // the next save, also after a restart, writes the renamed file
    const restarted = createPlatform(options)
    expect((await restarted.files.recent()).map(({ name }) => name)).toEqual(['plan.md'])
    await restarted.files.save({ ...write('# Later'), name: 'plan.md' })
    expect(files['/home/me/plan.md']).toBe('# Later')
    // storage refuses the new path, the only one a restart would know: the file goes back
    const write$ = vi.spyOn(storage, 'write').mockRejectedValueOnce(new Error('full'))
    await expect(restarted.files.rename!(opened!.id, 'lost.md')).rejects.toThrow()
    write$.mockRestore()
    expect(files['/home/me/plan.md']).toBe('# Later')
    expect(restarted.files.path!(opened!.id)).toBe('/home/me/plan.md')
    // a file with no copy in storage is listed under its new name
    await storage.write([
      { store: 'files', key: opened!.id, delete: true },
      {
        store: 'settings',
        key: `recent:${opened!.id}`,
        value: { id: opened!.id, name: 'plan.md', accessedAt: 1, away: true },
      },
    ])
    expect(await restarted.files.rename!(opened!.id, 'away.md')).toBe('renamed')
    expect(await restarted.files.recent()).toMatchObject([{ name: 'away.md', away: true }])
    // the name is taken: the next save asks where, as in a browser
    expect(await restarted.files.rename!(opened!.id, 'taken.md')).toBe('save-as')
    expect(files['/home/me/taken.md']).toBe('theirs')
  })

  it('a file renamed to the path of a document whose file is gone is that path’s only document', async () => {
    const files: Record<string, string> = { '/me/final.md': 'old', '/me/draft.md': 'draft' }
    const dialog = { open: ['/me/final.md'], save: '/me/other.md' }
    const { app } = fakeDesktop(files, dialog)
    const answer = app.answer
    app.answer = (command, args, body) => {
      if (command !== 'rename_file') return answer(command, args, body)
      const { path, name } = args as { path: string; name: string }
      const to = path.replace(/[^/]+$/, name)
      if (to in files) throw 'Cannot rename: File exists'
      files[to] = files[path]!
      delete files[path]
      return to
    }
    const options = {
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    }
    const platform = createPlatform(options)
    const [gone] = await platform.files.open({ accept: ['.md'] })
    dialog.open = ['/me/draft.md']
    const [draft] = await platform.files.open({ accept: ['.md'] })
    delete files['/me/final.md']
    expect(await platform.files.rename!(draft!.id, 'final.md')).toBe('renamed')
    expect(platform.files.path!(draft!.id)).toBe('/me/final.md')
    expect(platform.files.path!(gone!.id)).toBeUndefined()
    // neither a rename nor a save of the other tab reaches the draft, also after a restart
    await platform.files.rename!(gone!.id, 'archive.md')
    await createPlatform(options).files.save({ ...gone!, bytes: new TextEncoder().encode('mine') })
    expect(files).toEqual({ '/me/final.md': 'draft', '/me/other.md': 'mine' })
  })

  it('a save refused because another program holds the file has its own code', async () => {
    const files = { '/home/me/notes.md': '# Hello' }
    const { app } = fakeDesktop(files, { open: ['/home/me/notes.md'] })
    const answer = app.answer
    app.answer = (command, args, body) => {
      if (command === 'write_file')
        throw 'file-in-use: The file is in use by another program — try again. (sharing violation)'
      return answer(command, args, body)
    }
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const [opened] = await platform.files.open({ accept: ['.md'] })
    await expect(
      platform.files.save({ ...opened!, bytes: new TextEncoder().encode('# Changed') }),
    ).rejects.toMatchObject({ code: 'file-in-use' })
  })

  it('a save to a read-only file has its own code', async () => {
    const { app } = fakeDesktop({ '/home/me/notes.md': '# Hello' }, { open: ['/home/me/notes.md'] })
    const answer = app.answer
    app.answer = (command, args, body) => {
      if (command === 'write_file')
        throw 'permission-denied: Cannot write /home/me/notes.md: Permission denied (os error 13)'
      return answer(command, args, body)
    }
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const [opened] = await platform.files.open({ accept: ['.md'] })
    await expect(
      platform.files.save({ ...opened!, bytes: new TextEncoder().encode('# Changed') }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('a save to a drive or folder that is gone says so, not that the file could not be checked', async () => {
    const { app } = fakeDesktop(
      { '/media/usb/notes.md': '# Hello' },
      { open: ['/media/usb/notes.md'] },
    )
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const [opened] = await platform.files.open({ accept: ['.md'] })
    app.answer = () => {
      throw 'folder-missing: The drive or folder of /media/usb/notes.md cannot be found.'
    }
    await expect(
      platform.files.save({ ...opened!, bytes: new TextEncoder().encode('# Changed') }),
    ).rejects.toMatchObject({ code: 'folder-missing' })
  })

  it('a save to a full disk says so', async () => {
    const { app } = fakeDesktop({ '/home/me/notes.md': '# Hello' }, { open: ['/home/me/notes.md'] })
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const [opened] = await platform.files.open({ accept: ['.md'] })
    const answer = app.answer
    app.answer = (command, args, body) => {
      if (command === 'write_file')
        throw 'disk-full: Cannot write /home/me/notes.md: No space left on device (os error 28)'
      return answer(command, args, body)
    }
    await expect(
      platform.files.save({ ...opened!, bytes: new TextEncoder().encode('# Changed') }),
    ).rejects.toMatchObject({ code: 'disk-full' })
  })

  it('opens a native file and saves it back in place', async () => {
    const files = { '/home/me/notes.md': '# Hello' }
    fakeDesktop(files, { open: ['/home/me/notes.md'] })
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const [opened] = await platform.files.open({ accept: ['.md'] })
    expect(opened!.name).toBe('notes.md')
    expect(new TextDecoder().decode(opened!.bytes)).toBe('# Hello')
    await platform.files.save({ ...opened!, bytes: new TextEncoder().encode('# Changed') })
    expect(files['/home/me/notes.md']).toBe('# Changed')
    expect(platform.files.lastSaveResult(opened!.id)?.method).toBe('file-system')
  })

  it('a dropped file opens from its path, granted first, and saves back in place', async () => {
    const files: Record<string, string> = { '/home/me/notes.md': '# Hello' }
    const { app, calls } = fakeDesktop(files, {})
    const dropped = new File(['# Hello'], 'notes.md', { type: 'text/markdown' })
    app.paths.set(dropped, '/home/me/notes.md')
    const options = desktopPlatformOptions()
    expect(options.handleOf).toBe(droppedFileHandle)
    const platform = createPlatform({ ...options, storage: pathHandleStorage(new MemoryStorage()) })
    const opened = await platform.files.fromFile(dropped)
    expect(app.granted).toEqual(['/home/me/notes.md'])
    expect(calls[0]).toEqual({ command: 'read_file', args: { path: '/home/me/notes.md' } })
    expect(platform.files.path?.(opened.id)).toBe('/home/me/notes.md')
    await platform.files.save({ ...opened, bytes: new TextEncoder().encode('# Changed') })
    expect(files['/home/me/notes.md']).toBe('# Changed')
    expect(platform.files.lastSaveResult(opened.id)?.method).toBe('file-system')

    // a File the page built itself has no path: a copy of its own, saved with Save As
    const built = await platform.files.fromFile(new File(['x'], 'built.md'))
    expect(platform.files.path?.(built.id)).toBeUndefined()
    expect(app.granted).toEqual(['/home/me/notes.md'])
  })

  it('remembers the path across restarts and reuses the file ID', async () => {
    const files = { 'C:\\Docs\\report.docx': 'x' }
    fakeDesktop(files, { open: ['C:\\Docs\\report.docx'] })
    const storage = new MemoryStorage()
    const first = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(storage),
    })
    const [opened] = await first.files.open()
    const restarted = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(storage),
    })
    await restarted.files.save({ ...opened!, bytes: new TextEncoder().encode('y') })
    expect(files['C:\\Docs\\report.docx']).toBe('y')
    const [again] = await restarted.files.open()
    expect(again!.id).toBe(opened!.id)
  })

  it('treats a dismissed dialog as a cancellation', async () => {
    fakeDesktop({}, { open: [] })
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    expect(await platform.files.open()).toEqual([])
  })

  it('desktop pickers ask the native commands, not the dialog plugin', async () => {
    const files: Record<string, string> = {}
    const calls: { command: string; args: unknown }[] = []
    fakeDesktop(files, { save: '/home/me/new.md' }, calls)
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    await platform.files.open({ accept: ['.md'], multiple: true })
    const file = {
      id: 'n',
      name: 'new.md',
      bytes: new TextEncoder().encode('# New'),
      mimeType: 'text/markdown',
      lastModified: 0,
    }
    await platform.files.save(file, { saveAs: true })
    expect(files['/home/me/new.md']).toBe('# New')
    expect(calls.map((call) => call.command)).toEqual([
      'pick_open_files',
      'pick_save_file',
      // the one check before a write: is the target there (a newer audio project is not
      // written over; gladaudio.md, Versions)
      'file_size',
      'write_file',
    ])
    expect(calls[0]!.args).toMatchObject({ multiple: true, filters: [{ extensions: ['md'] }] })
    expect(calls[1]!.args).toMatchObject({ suggestedName: 'new.md' })
  })

  // docs/spec/desktop.md, Dialog start folder
  describe('where the dialogs start', () => {
    const bytes = new TextEncoder().encode('# Changed')
    const savedAs = (calls: { command: string; args: unknown }[]) =>
      calls.find((call) => call.command === 'pick_save_file')!.args as Record<string, unknown>

    it("Save As of a document with a file asks the native dialog to start in that file's folder", async () => {
      const calls: { command: string; args: unknown }[] = []
      fakeDesktop(
        { '/home/me/notes/today.md': '# Hello' },
        { open: ['/home/me/notes/today.md'], save: '/home/me/other/copy.md' },
        calls,
      )
      const platform = createPlatform({
        pickers: () => desktopPickers,
        storage: pathHandleStorage(new MemoryStorage()),
      })
      const [opened] = await platform.files.open({ accept: ['.md'] })
      await platform.files.save({ ...opened!, bytes }, { saveAs: true })
      expect(savedAs(calls)).toMatchObject({ currentPath: '/home/me/notes/today.md' })
      // the copy is now the document's file: the next Save As starts beside it
      await platform.files.save({ ...opened!, bytes }, { saveAs: true })
      expect(
        calls.filter((call) => call.command === 'pick_save_file').map((call) => call.args),
      ).toMatchObject([
        { currentPath: '/home/me/notes/today.md' },
        { currentPath: '/home/me/other/copy.md' },
      ])
    })

    it("a copy's Save As starts in its source file's folder", async () => {
      // Save As JPEG of a photo: the copy has an id of its own, the dialog starts beside the photo
      const calls: { command: string; args: unknown }[] = []
      fakeDesktop(
        { '/home/me/photos/photo.png': 'png' },
        { open: ['/home/me/photos/photo.png'], save: '/home/me/photos/photo.jpg' },
        calls,
      )
      const platform = createPlatform({
        pickers: () => desktopPickers,
        storage: pathHandleStorage(new MemoryStorage()),
      })
      const [opened] = await platform.files.open({ accept: ['.png'] })
      await platform.files.save(
        { ...opened!, id: 'copy', name: 'photo.jpg', bytes },
        { saveAs: true, startFrom: opened!.id },
      )
      expect(savedAs(calls)).toMatchObject({ currentPath: '/home/me/photos/photo.png' })
    })

    it("a new document's Save As and an export send no current path", async () => {
      const calls: { command: string; args: unknown }[] = []
      fakeDesktop({}, { save: '/home/me/new.md' }, calls)
      const platform = createPlatform({
        pickers: () => desktopPickers,
        storage: pathHandleStorage(new MemoryStorage()),
      })
      const file = {
        id: 'n',
        name: 'new.md',
        bytes,
        mimeType: 'text/markdown',
        lastModified: 0,
      }
      await platform.files.save(file, { saveAs: true })
      await platform.files.export({ ...file, id: 'x' })
      const asked = calls.filter((call) => call.command === 'pick_save_file')
      expect(asked).toHaveLength(2)
      for (const call of asked) expect(call.args).toMatchObject({ currentPath: null })
    })

    it('a file reopened from Recent after a restart sends no current path', async () => {
      // its handle is not recalled for this: the dialog starts in the last folder instead
      const calls: { command: string; args: unknown }[] = []
      fakeDesktop(
        { '/home/me/notes/today.md': '# Hello' },
        { open: ['/home/me/notes/today.md'], save: '/home/me/other/copy.md' },
        calls,
      )
      const storage = pathHandleStorage(new MemoryStorage())
      const before = createPlatform({ pickers: () => desktopPickers, storage })
      await before.files.open({ accept: ['.md'] })
      const restarted = createPlatform({ pickers: () => desktopPickers, storage })
      const [recent] = await restarted.files.recent()
      expect(recent?.name).toBe('today.md')
      await restarted.files.save({ ...recent!, bytes }, { saveAs: true })
      expect(savedAs(calls)).toMatchObject({ currentPath: null })
    })

    it('the open dialog sends no current path', async () => {
      const calls: { command: string; args: unknown }[] = []
      fakeDesktop({ '/home/me/notes.md': '# Hello' }, { open: ['/home/me/notes.md'] }, calls)
      const platform = createPlatform({
        pickers: () => desktopPickers,
        storage: pathHandleStorage(new MemoryStorage()),
      })
      await platform.files.open({ accept: ['.md'] })
      expect(calls[0]!.command).toBe('pick_open_files')
      expect(calls[0]!.args).not.toHaveProperty('currentPath')
    })
  })
})

describe('opening from the system (docs/spec/desktop.md, Opening a file from the system)', () => {
  it('files and document folders the system opens arrive as file and folder handles, at launch and while running', async () => {
    const { packPackage, unpackPackage } = await import('../src/package-folder')
    const files: Record<string, string> = { '/home/me/notes.md': '# Hello' }
    for (const [name, bytes] of unpackPackage(
      packPackage(
        new Map([
          ['mimetype', new TextEncoder().encode('application/vnd.gladoffice.document+zip')],
          ['body.gdt', new TextEncoder().encode('one')],
        ]),
      ),
    ))
      files[`/home/me/Report.gladdoc/${name}`] = new TextDecoder().decode(bytes)
    const { app } = fakeDesktop(files, {})
    const fileAnswer = app.answer
    app.answer = (command, args, body) => {
      if (command === 'get_launch_files')
        return [
          { path: '/home/me/notes.md', folder: false },
          { path: '/home/me/Report.gladdoc', folder: true },
        ]
      return fileAnswer(command, args, body)
    }
    const received: Parameters<Parameters<typeof onDesktopOpen>[0]>[0][] = []
    await onDesktopOpen((handles) => received.push(handles))
    // at launch: the queue the native side held
    expect(
      received[0]!.map((handle) => [handle.name, isDirectoryHandle(handle) ? 'directory' : 'file']),
    ).toEqual([
      ['notes.md', 'file'],
      ['Report.gladdoc', 'directory'],
    ])
    // the platform reads the folder as its package, the file as its bytes
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const opened = await platform.files.openHandles(received[0]!)
    expect(new TextDecoder().decode(opened[0]!.bytes)).toBe('# Hello')
    expect([...unpackPackage(opened[1]!.bytes).keys()]).toEqual(['mimetype', 'body.gdt'])
    // while running: a second launch's event
    app.emit('open-files', [
      { path: '/home/me/Report.gladdoc', folder: true },
      { path: '/home/me/notes.md', folder: false },
    ])
    await vi.waitFor(() => expect(received).toHaveLength(2))
    expect(
      received[1]!.map((handle) => [handle.name, isDirectoryHandle(handle) ? 'directory' : 'file']),
    ).toEqual([
      ['Report.gladdoc', 'directory'],
      ['notes.md', 'file'],
    ])
  })
})

describe('desktop package folders (docs/spec/gladdoc.md, Folder form)', () => {
  it('a .gladdoc folder saves through the folder dialog and opens again from its stored path', async () => {
    const { packPackage, unpackPackage } = await import('../src/package-folder')
    const files: Record<string, string> = { '/home/me/Docs/notes.txt': 'mine' }
    const { calls } = fakeDesktop(files, { folder: '/home/me/Docs' })
    const storage = new MemoryStorage()
    const platform = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(storage),
    })
    expect(platform.files.canSaveFolders?.()).toBe(true)
    const entries = (body: string) =>
      packPackage(
        new Map([
          ['mimetype', new TextEncoder().encode('application/vnd.gladoffice.document+zip')],
          ['document.json', new TextEncoder().encode('{"parts":[{"file":"body.gdt"}]}')],
          ['body.gdt', new TextEncoder().encode(body)],
        ]),
      )
    const saved = await platform.files.save(
      {
        id: 'd',
        name: 'Report.gladdoc',
        bytes: entries('one'),
        mimeType: 'application/vnd.gladoffice.document+zip',
        lastModified: 0,
      },
      { saveAs: true, folder: true },
    )
    expect(calls.some((call) => call.command === 'pick_folder')).toBe(true)
    expect(files['/home/me/Docs/Report.gladdoc/body.gdt']).toBe('one')
    expect(files['/home/me/Docs/notes.txt']).toBe('mine')
    // after a restart, the stored path is a folder's: Save writes into it
    const restarted = createPlatform({
      pickers: () => desktopPickers,
      storage: pathHandleStorage(storage),
    })
    await restarted.files.save({ ...saved, bytes: entries('two') })
    expect(files['/home/me/Docs/Report.gladdoc/body.gdt']).toBe('two')
    const reopened = await restarted.files.openHandles([
      (await pathHandleStorage(storage).get<StoredHandle>('handles', 'd'))!.handle,
    ])
    expect([...unpackPackage(reopened[0]!.bytes).keys()]).toEqual([
      'mimetype',
      'body.gdt',
      'document.json',
    ])
  })
})
