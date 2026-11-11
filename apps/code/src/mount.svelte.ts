// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import { EditorView } from '@codemirror/view'
import { redo, undo } from '@codemirror/commands'
import {
  decodeText,
  encodeText,
  isPlatformCancellation,
  mimeTypeForName,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
} from '@gladoffice/platform'
import CodeEditor from './CodeEditor.svelte'
import { createTextAgentSurface } from './agent/surface'
import { autoName } from './auto-name'
import { previewKindFor } from './preview'
import { loadStrings, translate } from './strings'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import './code.css'

const newFileName = 'Untitled.txt'
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** An image the Word export can embed: inline data only, nothing is fetched. WebP and
 * AVIF become PNG or JPEG (docs/spec/architecture.md, Office compatibility on save). */
async function inlineImage(src: string) {
  const match = /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([A-Za-z0-9+/=]+)$/.exec(src)
  if (!match) return null
  try {
    let bytes: Uint8Array = fromBase64(match[2]!)
    let mime = match[1]!
    let base64 = match[2]!
    if (mime === 'image/webp' || mime === 'image/avif') {
      const { browserConvertPicture, pictureFormat } = await import('@gladoffice/ooxml-repair')
      const out = await browserConvertPicture()?.(bytes, mime, pictureFormat(bytes))
      if (!out) return null
      bytes = out
      mime = out[0] === 0xff ? 'image/jpeg' : 'image/png'
      base64 = toBase64(out)
    }
    const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: mime }))
    const size = { widthPx: bitmap.width, heightPx: bitmap.height }
    bitmap.close()
    return {
      base64,
      mime: mime as 'image/png' | 'image/jpeg' | 'image/gif',
      ...size,
    }
  } catch {
    return null
  }
}

/** Markdown as Word: Mermaid and WaveDrom fences become pictures (SVG with a PNG fallback). */
async function markdownDocx(markdown: string): Promise<Uint8Array> {
  const [{ markdownToDocx }, { renderDiagramImage }] = await Promise.all([
    import('@gladoffice/markdown-docx'),
    import('@gladoffice/markdown-docx/diagrams'),
  ])
  return markdownToDocx(markdown, inlineImage, renderDiagramImage)
}

/** The Code & Text editor, mounted directly in the shell page. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  // what is on disk: replaced by each save, which may also rename the file
  let original = context.file
  let name = original?.name ?? newFileName
  // an untitled file keeps one id, so each capture replaces the same recovery copy
  const untitledId = crypto.randomUUID()
  const strings = await loadStrings(context.lang)
  const decoded = original
    ? decodeText(original.bytes)
    : { text: '', encoding: 'utf-8' as const, bom: false }
  if (!decoded) throw new Error(translate(strings, 'notText', { name }))

  let text = decoded.text
  let edited = false
  let view: EditorView | undefined
  const props = $state({
    printTarget: container,
    text,
    name,
    encoding: decoded.encoding,
    bom: decoded.bom,
    lang: context.lang,
    strings,
    /** quick access's Save: an edit no save holds yet (docs/spec/shell.md, Quick access) */
    unsaved: false,
    /** a failed export (docs/spec/quality.md, Bug reports): until the next edit or export */
    failure: null as { message: string; error: unknown } | null,
    onEdit(next: string) {
      text = next
      props.failure = null
      if (!edited) edited = true
      props.unsaved = true
      context.onDirty(true)
      // a new document is named from its first heading until it is saved
      if (!original) {
        const derived = autoName(text) ?? newFileName
        if (derived !== name) props.name = name = derived
      }
    },
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    async onExportWord(text: string) {
      props.failure = null
      try {
        const docx: OfficeFile = {
          id: crypto.randomUUID(),
          name: `${name.replace(/\.(md|markdown|html?)$/i, '')}.docx`,
          bytes: /\.html?$/i.test(name)
            ? // the page's layout, through html2docx
              await (await import('./html-word')).htmlToDocx(text)
            : await markdownDocx(text),
          mimeType: DOCX_MIME,
          lastModified: Date.now(),
        }
        // An export, not a save: the shell picks the destination (native dialog on the
        // desktop) and keeps it out of recent files; `false` means the user cancelled.
        await context.exportFile(docx)
      } catch (error) {
        // closing the save dialog is not a failure
        if (!isPlatformCancellation(error))
          props.failure = { message: error instanceof Error ? error.message : String(error), error }
      }
    },
    async onExportEpub(text: string) {
      props.failure = null
      try {
        const [{ markdownToHtml }, { htmlToEpub }] = await Promise.all([
          import('@gladoffice/markdown-docx'),
          import('@gladoffice/ebook/html-epub'),
        ])
        const title = name.replace(/\.(md|markdown)$/i, '')
        const page = await markdownToHtml(text, title)
        const body = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? ''
        await context.exportFile({
          id: crypto.randomUUID(),
          name: `${title}.epub`,
          bytes: await htmlToEpub(body, { title, language: props.lang }),
          mimeType: 'application/epub+zip',
          lastModified: Date.now(),
        })
      } catch (error) {
        if (!isPlatformCancellation(error))
          props.failure = { message: error instanceof Error ? error.message : String(error), error }
      }
    },
    onView(next: EditorView) {
      view = next
    },
  })
  const app = mount(CodeEditor, { target: container, props })
  context.onTitle(name)
  // The agent surface exists only for a shell-minted mount session (docs/spec/agent-editors.md).
  let agent: ReturnType<typeof createTextAgentSurface> | undefined
  if (context.agentSessionId) {
    flushSync()
    agent = createTextAgentSurface({
      view: () => view,
      file: () => ({ name, encoding: decoded.encoding, bom: decoded.bom }),
      // step summaries follow the interface language
      say: (key, params) => translate(props.strings, key, params),
      // the preview pane of a file type that has one (docs/spec/agent-editors.md, Render)
      preview: () =>
        previewKindFor(name) === null
          ? undefined
          : container.querySelector<HTMLElement>('.code-preview iframe, .code-preview img'),
    })
  }

  return {
    async save(): Promise<OfficeFile> {
      // Unedited files go back byte for byte, whatever their encoding.
      if (original && !edited) return original
      return {
        id: original?.id ?? untitledId,
        name,
        bytes: encodeText(text, decoded.encoding, decoded.bom),
        mimeType: original?.mimeType || mimeTypeForName(name),
        lastModified: Date.now(),
      }
    },
    saved(file: OfficeFile) {
      original = file
      name = file.name
      // Text typed while the shell wrote this file is not in it: stay edited, so the
      // next save writes it instead of returning the file on disk.
      edited = text !== decodeText(file.bytes)?.text
      props.unsaved = edited
      props.name = name
    },
    focus: () => view?.focus(),
    // the workspace control's history and navigation (docs/spec/agent-rpc.md)
    undo: () => !!view && undo(view),
    redo: () => !!view && redo(view),
    navigate(target) {
      if (!view || target.line === undefined || target.line > view.state.doc.lines) return false
      const { from } = view.state.doc.line(target.line)
      view.dispatch({
        selection: { anchor: from },
        effects: EditorView.scrollIntoView(from, { y: 'center' }),
      })
      return true
    },
    setLang(lang: string) {
      props.lang = lang
      void loadStrings(lang).then((next) => {
        if (props.lang === lang) props.strings = next
      })
    },
    ...(agent ? { agent } : {}),
    dispose: () => {
      agent?.dispose()
      void unmount(app)
    },
  }
}
