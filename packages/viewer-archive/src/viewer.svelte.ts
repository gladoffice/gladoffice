// SPDX-License-Identifier: Apache-2.0
/** The Archive viewer (docs/spec/viewers.md, Archive) on the shared viewer frame. */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import type { Viewer } from '@gladoffice/viewer-kit'
import { ArchiveError, readArchive, safePath, type Entry, type Reason } from './archive'
import ArchiveView from './ArchiveView.svelte'
import { extractable, extractTo, folderPicker, officeFile, saveAsZip, zipOf } from './extract'
import { stringsFor, text, uiLang, type Key } from './i18n'

const REASONS: Record<Reason, Key> = {
  encrypted: 'encrypted',
  rar: 'rar',
  unknown: 'unknown',
  corrupt: 'corrupt',
  method: 'method',
  tooLarge: 'tooLargeEntry',
}

/** the archive's name without its archive extensions (`pack.tar.gz` → `pack`) */
const stem = (name: string) => name.replace(/(\.tar)?\.(zip|7z|tar|gz|tgz)$/i, '') || name

export async function openArchive(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  let lang = uiLang(context.lang)
  let strings = await stringsFor(lang)
  const say = (error: unknown) =>
    error instanceof ArchiveError
      ? text(strings, lang, REASONS[error.reason])
      : error instanceof Error
        ? error.message
        : String(error)

  let archive
  try {
    archive = await readArchive(file.name, file.bytes)
  } catch (error) {
    if (error instanceof ArchiveError) {
      const key = error.reason === 'tooLarge' ? 'tooLargeArchive' : REASONS[error.reason]
      throw new Error(text(strings, lang, key), { cause: error })
    }
    throw error
  }

  async function open(entry: Entry) {
    try {
      const name = safePath(entry.path).pop() ?? entry.path
      context.openNew?.(officeFile(name, await entry.read(), entry.modified?.getTime()))
    } catch (error) {
      props.status = say(error)
    }
  }

  async function extract(entries: Entry[]) {
    const files = extractable(entries)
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
        const count = await extractTo(folder, files, (done, total) => {
          props.status = text(strings, lang, 'extracting', { done, total })
        })
        props.status = text(strings, lang, 'extracted', { count })
      } else if (files.length === 1) {
        const [entry] = files as [Entry]
        const name = safePath(entry.path).pop() ?? 'file'
        await context.exportFile(officeFile(name, await entry.read(), entry.modified?.getTime()))
      } else {
        await context.exportFile(officeFile(`${stem(file.name)}.zip`, await zipOf(files)))
      }
    } catch (error) {
      props.status = say(error)
    }
  }

  const props = $state({
    archive,
    lang,
    strings,
    status: '',
    onOpen: (entry: Entry) => void open(entry),
    // an entry no editor opens offers only Extract (docs/spec/viewers.md, Shell)
    canOpen: (entry: Entry) =>
      !!context.openNew && (context.canOpen?.(safePath(entry.path).pop() ?? entry.path) ?? true),
    onExtract: (entries: Entry[]) => void extract(entries),
  })

  let host: HTMLElement | undefined
  return {
    mount(target) {
      host = target
      const view = mount(ArchiveView, { target, props })
      return () => void unmount(view)
    },
    converters: [
      {
        id: 'zip',
        extensions: ['zip'],
        mimeType: 'application/zip',
        convert: () => saveAsZip(archive, file.bytes),
      },
    ],
    async setLang(code) {
      lang = uiLang(code)
      strings = await stringsFor(lang)
      props.lang = lang
      props.strings = strings
    },
    focus: () => host?.querySelector<HTMLElement>('.va-list')?.focus(),
    reader: () => import('./reader').then((m) => m.archiveReader(archive)),
  }
}
