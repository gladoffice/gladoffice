// SPDX-License-Identifier: Apache-2.0
import { mount, unmount } from 'svelte'
import type { EditorView } from '@codemirror/view'
import {
  decodeText,
  encodeText,
  mimeTypeForName,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
} from '@gladoffice/platform'
import CodeEditor from './CodeEditor.svelte'
import { loadStrings, translate } from './strings'
import './code.css'

const newFileName = 'Untitled.txt'

/** The Code & Text editor, mounted directly in the shell page. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  const original = context.file
  const name = original?.name ?? newFileName
  const strings = await loadStrings(context.lang)
  const decoded = original
    ? decodeText(original.bytes)
    : { text: '', encoding: 'utf-8' as const, bom: false }
  if (!decoded) throw new Error(translate(strings, 'notText', { name }))

  let text = decoded.text
  let edited = false
  let view: EditorView | undefined
  const props = $state({
    text,
    name,
    encoding: decoded.encoding,
    bom: decoded.bom,
    lang: context.lang,
    strings,
    onEdit(next: string) {
      text = next
      if (!edited) edited = true
      context.onDirty(true)
    },
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    onView(next: EditorView) {
      view = next
    },
  })
  const app = mount(CodeEditor, { target: container, props })
  context.onTitle(name)

  return {
    async save(): Promise<OfficeFile> {
      // Unedited files go back byte for byte, whatever their encoding.
      if (original && !edited) return original
      return {
        id: original?.id ?? crypto.randomUUID(),
        name,
        bytes: encodeText(text, decoded.encoding, decoded.bom),
        mimeType: original?.mimeType || mimeTypeForName(name),
        lastModified: Date.now(),
      }
    },
    focus: () => view?.focus(),
    setLang(lang: string) {
      props.lang = lang
      void loadStrings(lang).then((next) => {
        if (props.lang === lang) props.strings = next
      })
    },
    dispose: () => void unmount(app),
  }
}
