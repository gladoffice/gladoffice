// SPDX-License-Identifier: Apache-2.0
/** The Archive viewer (docs/spec/viewers.md, Archive) on the shared viewer frame. */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import type { Viewer } from '@gladoffice/viewer-kit'
import { ARCHIVE_FORMATS } from './formats'
import {
  ArchiveError,
  readArchive,
  safePath,
  type Archive,
  type Entry,
  type Reason,
} from './archive'
import ArchiveView from './ArchiveView.svelte'
import { entryFile, extractTo, folderPicker, officeFile, saveAsZip, stem, zipOf } from './extract'
import { stringsFor, text, uiLang, type Key } from './i18n'

const REASONS: Record<Reason, Key> = {
  encrypted: 'encrypted',
  rar: 'rar',
  unknown: 'unknown',
  corrupt: 'corrupt',
  method: 'method',
  tooLarge: 'tooLargeEntry',
}

export async function openArchive(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  let lang = uiLang(context.lang)
  let strings = await stringsFor(lang)
  const say = (error: unknown) =>
    error instanceof ArchiveError
      ? text(strings, lang, REASONS[error.reason])
      : error instanceof Error
        ? error.message
        : String(error)

  let archive: Archive
  try {
    archive = await readArchive(file.name, file.bytes)
    await yieldToMain() // reading and showing a long list are each long enough
  } catch (error) {
    if (error instanceof ArchiveError) {
      const key = error.reason === 'tooLarge' ? 'tooLargeArchive' : REASONS[error.reason]
      throw new Error(text(strings, lang, key), { cause: error })
    }
    throw error
  }

  /** Runs `work`; when that takes long, the status names what is being unpacked meanwhile. */
  async function unpacking<T>(name: string, work: Promise<T>): Promise<T> {
    let shown = ''
    const timer = setTimeout(
      () => (props.status = shown = text(strings, lang, 'unpacking', { name })),
      300,
    )
    try {
      return await work
    } finally {
      clearTimeout(timer)
      if (shown && props.status === shown) props.status = ''
    }
  }

  async function open(entry: Entry) {
    try {
      const name = safePath(entry.path).pop() ?? entry.path
      const bytes = await unpacking(name, entry.read())
      // the archive can be closed while a large entry unpacks
      if (host) context.openNew?.(officeFile(name, bytes, entry.modified?.getTime()))
    } catch (error) {
      props.status = say(error)
    }
  }

  /** what to tell the user about entries left out: how many, and the first few names */
  const skippedNote = (skipped: string[]) =>
    skipped.length
      ? text(strings, lang, 'skipped', {
          count: skipped.length,
          names: skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? ', …' : ''),
        })
      : ''

  async function extract(entries: Entry[]) {
    // blocked or damaged entries are skipped and named; they never stop the rest. In archive
    // order: a 7z keeps only its last unpacked folder, so tree order would unpack them again
    const order = new Map(archive.entries.map((entry, i) => [entry, i]))
    const files = entries
      .filter((entry) => !entry.dir)
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    if (!files.length) return
    try {
      const picker = folderPicker()
      if (picker) {
        let folder
        try {
          folder = await picker({ mode: 'readwrite' })
        } catch {
          return // the user closed the picker
        }
        const { written, skipped } = await extractTo(folder, files, (done, total) => {
          props.status = text(strings, lang, 'extracting', { done, total })
        })
        props.status = [text(strings, lang, 'extracted', { count: written }), skippedNote(skipped)]
          .filter(Boolean)
          .join(' ')
      } else if (files.length === 1) {
        await context.exportFile(await unpacking(files[0]!.path, entryFile(files[0]!)))
      } else {
        const { bytes, skipped } = await unpacking(file.name, zipOf(files))
        props.status = skippedNote(skipped)
        await context.exportFile(officeFile(`${stem(file.name)}.zip`, bytes))
      }
    } catch (error) {
      props.status = say(error)
    }
  }

  const props = $state({ lang, strings, status: '' })
  const viewProps = {
    // not in the state: a proxy of each of 60,000 entries held the page for a second
    archive,
    get lang() {
      return props.lang
    },
    get strings() {
      return props.strings
    },
    get status() {
      return props.status
    },
    onOpen: (entry: Entry) => void open(entry),
    // an entry no editor opens offers only Extract (docs/spec/viewers.md, Shell)
    canOpen: (entry: Entry) =>
      !!context.openNew && (context.canOpen?.(safePath(entry.path).pop() ?? entry.path) ?? true),
    onExtract: (entries: Entry[]) => void extract(entries),
  }

  let host: HTMLElement | undefined
  return {
    mount(target) {
      host = target
      const view = mount(ArchiveView, { target, props: viewProps })
      return () => {
        host = undefined
        void unmount(view)
      }
    },
    converters: [
      {
        ...ARCHIVE_FORMATS.zip,
        // entries that cannot be unpacked are left out; the shell names them once saved
        convert: async () => {
          const { bytes, skipped } = await saveAsZip(archive, file.bytes)
          return skipped.length ? { bytes, notices: [skippedNote(skipped)] } : bytes
        },
      },
    ],
    async setLang(code) {
      lang = uiLang(code)
      strings = await stringsFor(lang)
      props.lang = lang
      props.strings = strings
    },
    focus: () => host?.querySelector<HTMLElement>('.va-list')?.focus(),
    reader: () => import('./reader').then((m) => m.archiveReader(archive, file.name)),
  }
}
