// SPDX-License-Identifier: Apache-2.0
/** The Notebook viewer's content and converters (docs/spec/viewers.md, Notebook). */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { baseName, type Converter, type Viewer } from '@gladoffice/viewer-kit'
import { NOTEBOOK_FORMATS } from './formats'
import { stringsFor, text, uiLang, type Strings } from './i18n'
import { parseNotebook, type Notebook } from './nbformat'
import { cellsHtml, loadTools } from './render'
import NotebookView from './NotebookView.svelte'

export async function openNotebook(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  let notebook: Notebook
  try {
    notebook = parseNotebook(new TextDecoder().decode(file.bytes))
  } catch (error) {
    const code = uiLang(context.lang)
    throw new Error(text(await stringsFor(code), code, 'notNotebook'), { cause: error })
  }
  const tools = await loadTools(notebook.language)
  const strings = await stringsFor(uiLang(context.lang))
  const state = $state({
    lang: context.lang,
    strings: strings as Strings,
    html: await cellsHtml(notebook, tools, 'view', strings.htmlOutput),
  })
  async function setLang(lang: string) {
    state.lang = lang
    const next = await stringsFor(uiLang(lang))
    if (state.lang !== lang) return
    const html = await cellsHtml(notebook, tools, 'view', next.htmlOutput)
    if (state.lang !== lang) return
    state.strings = next
    state.html = html
  }
  const title = baseName(file.name)

  const converters: Converter[] = [
    {
      ...NOTEBOOK_FORMATS.html,
      async convert() {
        const { notebookPage } = await import('./render')
        return new TextEncoder().encode(await notebookPage(notebook, title, tools))
      },
    },
    {
      ...NOTEBOOK_FORMATS.pdf,
      async convert() {
        const { notebookPdf } = await import('./pdf')
        return notebookPdf(notebook, title, tools)
      },
    },
    {
      ...NOTEBOOK_FORMATS.py,
      async convert() {
        const { notebookPy } = await import('./py')
        return new TextEncoder().encode(notebookPy(notebook))
      },
    },
  ]

  return {
    mount(target) {
      const app = mount(NotebookView, {
        target,
        props: {
          empty: notebook.cells.length === 0,
          get html() {
            return state.html
          },
          get strings() {
            return state.strings
          },
        },
      })
      return () => void unmount(app)
    },
    converters,
    reader: () => import('./reader').then((m) => m.notebookReader(notebook)),
    setLang: (lang) => void setLang(lang),
  }
}
