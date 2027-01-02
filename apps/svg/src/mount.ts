// SPDX-License-Identifier: Apache-2.0
import { mount, unmount } from 'svelte'
import type { EditorCapture, EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
// the modules alone, not the platform's entry, whose 9 KB chunk the SVG editor's first open
// does not need (apps/web/config/shared-helpers.ts, platformBasics)
import { documentEdits } from '@gladoffice/platform/document-edits'
import { isPlatformCancellation } from '@gladoffice/platform/errors'
import { decodeText } from '@gladoffice/platform/text'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { setToastLoader } from '@gladoffice/ui/toast-bus'
import App from './App.svelte'
import { TooManyFramesError } from './bones/bake'
import { createLazySvgAgentSurface } from './agent/lazy'
import { SVG_EXPORT_FORMATS } from './io/export-formats'
import { serializeSvgFile } from './io/svg-file'
import { hasOwnScript } from './io/svg-script'
import { msg } from './i18n'
import { timeline } from './lazy-parts'
import { createBlankProject } from './model/factories'
import type { Project } from './model/types'
import { Editor as SvgEditor } from './store/editor.svelte'
import { enterMode } from './store/mode'
import { importLottieDocument, openSvgText, openVectorFile } from './utils/file-operations'
import './styles/theme.css'
import './styles/global.css'

const newFileName = 'Untitled.svg'

// The tabs share the shell page, so they share one toast host there, outside every tab's
// container (a hidden tab hides what it holds), loaded with the first toast (docs/spec/shell.md,
// One editor toast); a failed load is tried again with the next toast
const loadToastHost = (): void =>
  void import('@gladoffice/ui/svelte/ToastHost.svelte').then(
    ({ default: host }) => void mount(host, { target: document.body }),
    () => setToastLoader(loadToastHost),
  )
setToastLoader(loadToastHost)
const SVG_MIME = 'image/svg+xml'

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left === right) return true
  if (left.byteLength !== right.byteLength) return false
  return left.every((byte, index) => byte === right[index])
}

/** The SVG editor, mounted directly in the shell page; one editor state per tab. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  // what is on disk: replaced by each save, which may also rename the file
  let original = context.file
  let name = original?.name ?? newFileName
  // what the tab is called: exports start from it (docs/spec/svg-editor.md, Export)
  let tabName = original?.name.replace(/\.svg$/i, '')
  // an untitled file keeps one id, so each capture replaces the same recovery copy
  const untitledId = crypto.randomUUID()

  const editor = new SvgEditor({
    keyTarget: container,
    host: {
      request: (command) => context.request?.(command),
      imported: () => imported(),
      onBusy: (message) => context.onBusy?.(message),
      ...(context.keepWork ? { keepWork: context.keepWork } : {}),
      exportFile: (file) =>
        context.exportFile({
          id: crypto.randomUUID(),
          name: file.name,
          bytes: file.bytes,
          mimeType: file.mimeType,
          lastModified: Date.now(),
        }),
      ...(context.openNew
        ? {
            openNew: (file: { name: string; bytes: Uint8Array; mimeType: string }) =>
              context.openNew!({
                id: crypto.randomUUID(),
                name: file.name,
                bytes: file.bytes,
                mimeType: file.mimeType,
                lastModified: Date.now(),
              }),
          }
        : {}),
      documentName: () => tabName,
      ...(context.openLibrary
        ? {
            openAssets: () => context.openLibrary!('svg-assets', { insert: true }),
            ...(context.libraryHref
              ? { assetsHref: context.libraryHref('svg-assets', { insert: true }) }
              : {}),
          }
        : {}),
      async pickFile(accept) {
        try {
          const [picked] = await context.platform.files.open({ accept, record: false })
          return picked ? { name: picked.name, bytes: picked.bytes } : null
        } catch (error) {
          if (isPlatformCancellation(error)) return null
          throw error
        }
      },
    },
  })
  await editor.setLang(context.lang)

  // an Illustrator file the shell routed here becomes a new drawing per artboard, saved as
  // .svg, never over the .ai (svg-editor.md, Import of .ai and PDF)
  const illustrator = original && /\.ai$/i.test(original.name) ? original : undefined
  if (illustrator) {
    original = undefined
    name = illustrator.name.replace(/\.ai$/i, '.svg')
    tabName = name.replace(/\.svg$/i, '')
  }
  if (original) {
    const decoded = decodeText(original.bytes)
    if (!decoded) throw new Error(editor.t('toast.openFailed'))
    await openSvgText(editor, decoded.text, name, context)
    // an animated drawing shows its timeline from the start; one that fails is asked for again
    if (editor.mode.mode === 'animate') await timeline.load().catch(() => {})
    // the page gets a turn before the editor mounts and first draws
    await yieldToMain()
  } else {
    // A new document: a blank artboard, ready to draw on.
    editor.document.replaceProject(createBlankProject(), true)
    enterMode(editor, 'design')
  }
  editor.document.edits = documentEdits(context)
  editor.document.openedUnsaved = !!context.unsaved

  const app = mount(App, {
    target: container,
    props: {
      editor,
      front: context.front,
      onImportLottie: () => void importLottieDocument(editor),
    },
  })
  context.onTitle(name)
  const closed = new AbortController()
  let importing: ReturnType<typeof openVectorFile> | undefined
  if (illustrator) {
    context.onSaveAsFirst?.()
    importing = openVectorFile(editor, illustrator.bytes, illustrator.name, closed.signal)
  }
  /**
   * A file written before the import ends, or after it failed, would be a blank drawing under
   * the .ai's name; what the user drew instead is theirs to save.
   */
  const imported = async () => {
    const failure = await importing
    if (failure && !editor.document.isDirty()) throw new Error(editor.t(failure))
    // for good: a save makes the drawing clean again
    importing = undefined
  }

  // The agent surface exists only for a shell-minted mount session; it loads when the dock
  // first asks (docs/spec/svg-editor.md, AI). The editor adds no AI control of its own.
  let aiPictures = false
  const agent = context.agentSessionId
    ? createLazySvgAgentSurface({
        editor,
        pictures: () => aiPictures,
        // the files the user attached to a message (svg-editor.md, AI)
        ...(context.agentHost?.readAttachment
          ? { readAttachment: context.agentHost.readAttachment.bind(context.agentHost) }
          : {}),
      })
    : undefined

  // The bytes the last save produced, and the revision they hold.
  let captured: { bytes: Uint8Array; revision: number } | null = null
  let recoveryStop: AbortController | undefined

  const fileBytes = (project: Project): Uint8Array => {
    try {
      return new TextEncoder().encode(serializeSvgFile(project))
    } catch (error) {
      // the shell's notice shows an error's own message
      throw error instanceof TooManyFramesError ? new Error(editor.t(error.key)) : error
    }
  }
  /** the same bytes, made in a worker, or here where that fails */
  const copyBytes = async (project: Project): Promise<Uint8Array> => {
    const { signal } = (recoveryStop = new AbortController())
    try {
      const { copyOffPage } = await import('./io/svg-copy')
      return await copyOffPage(project, signal)
    } catch {
      signal.throwIfAborted()
      return fileBytes(project)
    }
  }

  return {
    async save(options?: { background?: boolean }): Promise<EditorCapture> {
      if (importing) await imported()
      // the drawing and its revision in one synchronous step (docs/spec/shell.md, Save state)
      const { rev } = editor.document.edits
      // An unedited file goes back byte for byte.
      if (original && !editor.document.isDirty()) return { ...original, rev }
      const { project } = editor.document
      // a hidden page may be gone the next moment, and nobody waits for it
      const offPage = options?.background && !document.hidden
      const bytes = offPage ? await copyBytes(project) : fileBytes(project)
      // A recovery capture is no save: it must not replace the receipt of a pending one.
      if (!options?.background) {
        captured = { bytes, revision: editor.document.historyRevision }
        // the opened file's script goes with it, unrun here (svg-editor.md, Import safety)
        if (hasOwnScript(project)) editor.showToast(msg('io.svg.scriptSaved'))
      }
      return {
        id: original?.id ?? untitledId,
        name,
        bytes,
        mimeType: SVG_MIME,
        lastModified: Date.now(),
        rev,
      }
    },
    stopRecoveryCopy: () => recoveryStop?.abort(),
    saved(file: OfficeFile) {
      original = file
      name = file.name
      tabName = file.name.replace(/\.svg$/i, '')
      // Edits made while the shell wrote the file are not in it: they stay dirty.
      if (captured && sameBytes(captured.bytes, file.bytes))
        editor.document.markSaved(captured.revision)
      captured = null
      editor.document.openedUnsaved = false
    },
    // the tab's own history, as Quick access and the shortcuts step it
    undo() {
      if (!editor.document.canUndo()) return false
      editor.document.undo()
      return true
    },
    redo() {
      if (!editor.document.canRedo()) return false
      editor.document.redo()
      return true
    },
    focus() {
      container.querySelector<HTMLElement>('.canvas-viewport')?.focus({ preventScroll: true })
    },
    // the user renamed the tab: no edit, only the name exports start from
    rename(next: string) {
      tabName = next
    },
    setLang(lang: string) {
      void editor.setLang(lang)
    },
    // an asset the shell's library chose for this drawing (libraries.md, 3 and 5)
    insertLibraryItem: async (item) =>
      (await import('./store/insert-asset')).insertLibraryItem(editor, item),
    setTheme(theme: 'light' | 'dark') {
      editor.theme = theme
    },
    // whether svg_read offers a picture; the dock itself shows only once AI is configured
    setAi(_available: boolean, pictures?: boolean) {
      aiPictures = pictures ?? false
    },
    ...(agent ? { agent } : {}),
    // the Export dialog's Lottie, dotLottie, video and GIF, written nowhere (conversions.md 10.7)
    exportFormats: () => SVG_EXPORT_FORMATS,
    async exportAs(format, options) {
      if (importing) await imported()
      const { exportSvgAs } = await import('./io/headless-export')
      const file = await exportSvgAs(editor.document.project, format, {
        name: tabName,
        t: editor.t,
        ...(options?.settings ? { settings: options.settings } : {}),
        ...(options?.onProgress ? { onProgress: options.onProgress } : {}),
      })
      return {
        id: crypto.randomUUID(),
        name: file.name,
        bytes: file.bytes,
        mimeType: file.mimeType,
        lastModified: Date.now(),
        ...(file.notices.length ? { notices: file.notices } : {}),
      }
    },
    dispose() {
      closed.abort()
      recoveryStop?.abort()
      agent?.dispose()
      editor.document.edits = documentEdits({ onDirty() {} })
      void unmount(app)
    },
  }
}
