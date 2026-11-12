// SPDX-License-Identifier: Apache-2.0
/**
 * The DjVu & XPS viewer's content and converters (docs/spec/viewers.md, Fixed-page
 * documents). The format's reader loads when the file opens; the writers on Save As.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import type { Converter, Viewer } from '@gladoffice/viewer-kit'
import { stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import { openPaged, PagedError, type PagedDocument } from './paged'
import type { PageView } from './view'
import PagedActions from './PagedActions.svelte'
import PagedView from './PagedView.svelte'

export interface PagedUi {
  strings: Strings
  lang: ReturnType<typeof uiLang>
  /** the current page, from 1 */
  page: number
  count: number
  fit: boolean
  /** the page view, once mounted */
  view: PageView | undefined
}

export async function openPagedViewer(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  const lang = uiLang(context.lang)
  const ui: PagedUi = $state({
    strings: await stringsFor(lang),
    lang,
    page: 1,
    count: 0,
    fit: true,
    view: undefined,
  })
  const t = (key: Key) => text(ui.strings, ui.lang, key)

  let doc: PagedDocument
  try {
    doc = await openPaged(file.bytes, file.name)
  } catch (error) {
    throw new Error(t(error instanceof PagedError ? error.reason : 'notPaged'), { cause: error })
  }
  ui.count = doc.pageCount

  const converters: Converter[] = [
    {
      id: 'pdf',
      extensions: ['pdf'],
      mimeType: 'application/pdf',
      async convert({ onProgress }) {
        const { pagesPdf } = await import('./convert')
        return { bytes: await pagesPdf(doc, onProgress), notices: [t('pdfNoText')] }
      },
    },
    {
      id: 'png',
      extensions: ['png'],
      mimeType: 'image/png',
      async convert() {
        const { pagePng } = await import('./convert')
        return pagePng(doc, ui.page - 1)
      },
    },
  ]

  return {
    mount(target) {
      const app = mount(PagedView, { target, props: { ui, doc } })
      return () => {
        void unmount(app)
        doc.close()
      }
    },
    mountActions(target) {
      const app = mount(PagedActions, { target, props: { ui } })
      return () => void unmount(app)
    },
    converters,
    async setLang(code) {
      const next = uiLang(code)
      ui.strings = await stringsFor(next)
      ui.lang = next
    },
    focus: () => ui.view?.focus(),
    reader: () => import('./reader').then((m) => m.pagedReader(doc)),
  }
}
