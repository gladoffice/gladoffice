// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a book in the viewer (docs/spec/viewers.md, E-book): protected books and KFX are
 * refused with a plain reason, the rest is read by foliate-js and shown in the reader.
 * Loaded only when a book opens.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { baseName, type Viewer } from '@gladoffice/viewer-kit'
import type { Book } from './book'
import { bookConverters, DOCX_MIME } from './convert/index'
import { innerBook } from './fbz'
import { refusal } from './drm'
import EbookViewer from './EbookViewer.svelte'
import EditAsDocument from './EditAsDocument.svelte'
import { makeBook } from './foliate'
import { stringsFor, text, uiLang, type Key } from './i18n'
import { bookKey } from './reader-state'
import { text as metaText } from './convert/model'

export async function openEbook(opened: OfficeFile, context: EditorContext): Promise<Viewer> {
  const strings = await stringsFor(uiLang(context.lang))
  const fail = (key: Key) => new Error(text(strings, uiLang(context.lang), key))
  // an FBZ is the FB2 inside it, for the reader, Save As and the remembered state alike
  let file: OfficeFile
  try {
    file = innerBook(opened)
  } catch (error) {
    throw Object.assign(fail('unreadableBook'), { cause: error })
  }
  // a zip (EPUB, CBZ) passes the zip-bomb gate before anything reads its entries: foliate's
  // zip reader inflates an entry whole (security review 2026-11-13)
  if (file.bytes[0] === 0x50 && file.bytes[1] === 0x4b) {
    const { assertZipInflatesWithinLimits, ZipLimitError } = await import('@gladoffice/zip-gate')
    try {
      await assertZipInflatesWithinLimits(file.bytes)
    } catch (error) {
      // an honest size or part count past the limits; a size that lies has no `bytes`
      const tooLarge =
        error instanceof ZipLimitError &&
        error.detail.limit > 0 &&
        (error.detail.bytes !== undefined || error.detail.entries !== undefined)
      throw Object.assign(fail(tooLarge ? 'tooLargeBook' : 'unreadableBook'), { cause: error })
    }
  }
  const why = refusal(file.bytes)
  if (why) throw fail(why === 'drm' ? 'protectedBook' : 'kfxBook')
  let book
  try {
    book = await makeBook(new File([file.bytes.slice()], file.name, { type: file.mimeType }))
  } catch (error) {
    throw Object.assign(fail('unreadableBook'), { cause: error })
  }
  const comic = /\.cbz$/i.test(file.name)
  let pending: Promise<Book> | null = null
  const model = () =>
    (pending ??= import('./convert/model').then((m) => m.toModel(book, file.name, file.bytes)))
  const key = await bookKey(metaText(book.metadata?.identifier), file.bytes)

  const props = $state({ book, stateKey: key, lang: context.lang, strings, front: context.front })
  const action = $state({
    label: text(strings, uiLang(context.lang), 'editAsDocument'),
    busyLabel: text(strings, uiLang(context.lang), 'converting'),
    status: '',
    busy: false,
    async onclick() {
      action.busy = true
      action.status = ''
      try {
        const bytes = await (await import('./convert/docx')).toDocx(await model())
        context.openNew?.({
          id: crypto.randomUUID(),
          name: `${baseName(file.name)}.docx`,
          bytes,
          mimeType: DOCX_MIME,
          lastModified: Date.now(),
        })
      } catch (error) {
        action.status = text(strings, uiLang(props.lang), 'convertFailed', {
          error: error instanceof Error ? error.message : String(error),
        })
      } finally {
        action.busy = false
      }
    },
  })

  let host: HTMLElement | null = null
  return {
    mount(target) {
      host = target
      const app = mount(EbookViewer, { target, props })
      return () => void unmount(app)
    },
    ...(comic || !context.openNew
      ? {}
      : {
          mountActions(target: HTMLElement) {
            const app = mount(EditAsDocument, { target, props: action })
            return () => void unmount(app)
          },
        }),
    converters: bookConverters(model, comic),
    setLang(lang) {
      props.lang = lang
      void stringsFor(uiLang(lang)).then((next) => {
        if (props.lang !== lang) return
        props.strings = next
        action.label = text(next, uiLang(lang), 'editAsDocument')
        action.busyLabel = text(next, uiLang(lang), 'converting')
      })
    },
    focus: () => host?.querySelector<HTMLElement>('.eb')?.focus(),
    reader: () => import('./reader').then((m) => m.ebookReader(model, key)),
  }
}
