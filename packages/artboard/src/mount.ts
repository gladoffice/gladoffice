// SPDX-License-Identifier: Apache-2.0
/**
 * The GladOffice editor contract for the artboard editor (docs/spec/architecture.md):
 * `mountEditor(container, context)` opens an `.oab` file (or a blank design, or a design
 * made from a template) in the host page and returns an `EditorHandle`.
 */
import { flushSync, mount, unmount } from 'svelte'
import './styles.css'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import Editor from './Editor.svelte'
import type { EditorConfig, TemplateLibrary } from './components/config'
import { setTheme } from './components/host.svelte'
import { closeOverlays } from './components/overlays.svelte'
import { ui } from './components/uiState.svelte'
import { parseOab, serializeDoc } from './export/oab'
import type { SemanticRequest } from './export/semantic'
import { setLang } from './i18n'
import { editor } from './store/editorStore.svelte'
import type { ArtboardDocument, DocKind } from './types'
import { createDocument, docFromTemplate } from './utils/factory'
import { inlineTemplateImages } from './utils/inlineImages'

/** Media type of `.oab` files (a JSON snapshot of the design). */
export const OAB_MIME = 'application/vnd.gladoffice.oab+json'

export type Theme = 'light' | 'dark'
export type HostCommand = 'save' | 'save-as' | 'open' | 'home'

/**
 * The shared `EditorContext` plus what the artboard needs. Fields marked "spec" are in
 * the architecture contract but not yet in `@gladoffice/platform`'s type.
 */
export interface ArtboardEditorContext extends EditorContext {
  /** spec: current chrome theme (default light) */
  theme?: Theme
  /** spec: a provider is configured (no AI control exists yet in this editor) */
  ai?: boolean
  /** spec: ask the host to run a command it owns (Ctrl/Cmd+S sends `save`) */
  request?: (command: HostCommand) => void
  /** PowerPoint export of a deck (the island provides it) */
  toPptx?: EditorConfig['toPptx']
  /** the user's AI provider, for "Generate semantic code" (the island provides it) */
  askAi?: (request: SemanticRequest) => Promise<string>
  /** template catalog for the Templates panel and for `template` below */
  templates?: TemplateLibrary
  /**
   * When `file` is absent: create the design from this template id (needs `templates`).
   * Its images are copied into the document, so the saved file is self-contained.
   */
  template?: string
  /** When `file` and `template` are absent: size, name and kind of the blank design */
  blank?: { width: number; height: number; name?: string; kind?: DocKind }
}

export interface ArtboardEditorHandle extends EditorHandle {
  focus(): void
  setLang(lang: string): Promise<void>
  setTheme(theme: Theme): void
  setAi(available: boolean): void
}

const DEFAULT_BLANK: NonNullable<ArtboardEditorContext['blank']> = { width: 1080, height: 1080 }

let active: { dispose: () => void } | null = null

/** File name for a design title: the `.oab` extension is added once. */
export function oabFileName(title: string): string {
  const cleaned = title.replace(/[/\\?%*:|"<>]/g, '').trim() || 'Untitled design'
  return /\.oab$/i.test(cleaned) ? cleaned : `${cleaned}.oab`
}

async function openDocument(context: ArtboardEditorContext): Promise<ArtboardDocument> {
  if (context.file) return parseOab(new TextDecoder().decode(context.file.bytes))
  if (context.template) {
    if (!context.templates) throw new Error('A template id needs a template library')
    const template = await context.templates.load(context.template)
    return docFromTemplate(await inlineTemplateImages(template))
  }
  const blank = context.blank ?? DEFAULT_BLANK
  const doc = createDocument(blank)
  if (blank.kind) doc.kind = blank.kind
  return doc
}

/**
 * Mount the editor into `container`. One artboard editor can be mounted at a time
 * (its store is a module singleton): mounting again disposes the previous one.
 */
export async function mountEditor(
  container: HTMLElement,
  context: ArtboardEditorContext,
): Promise<ArtboardEditorHandle> {
  setTheme(context.theme ?? 'light')
  const [doc] = await Promise.all([openDocument(context), setLang(context.lang)])

  active?.dispose()

  // report the title and the unsaved state when they change (the editor reports often)
  let lastTitle: string | null = null
  let lastDirty: boolean | null = null
  const config: EditorConfig = {
    templates: context.templates,
    request: context.request ? (command) => context.request?.(command) : undefined,
    onCreateDocument: context.openNew
      ? (copy) =>
          context.openNew?.({
            id: crypto.randomUUID(),
            name: oabFileName(copy.name),
            bytes: new TextEncoder().encode(serializeDoc(copy)),
            mimeType: OAB_MIME,
            lastModified: Date.now(),
          })
      : undefined,
    askAi: context.askAi,
    toPptx: context.toPptx,
    saveExport: context.exportFile
      ? async (blob, name) =>
          context.exportFile!({
            id: crypto.randomUUID(),
            name,
            bytes: new Uint8Array(await blob.arrayBuffer()),
            mimeType: blob.type || 'application/octet-stream',
            lastModified: Date.now(),
          })
      : undefined,
    onOpenCode: context.openNew
      ? (name, html) =>
          context.openNew?.({
            id: crypto.randomUUID(),
            name,
            bytes: new TextEncoder().encode(html),
            mimeType: 'text/html',
            lastModified: Date.now(),
          })
      : undefined,
    storage: context.platform?.settings,
    onTitle: (title) => {
      if (title !== lastTitle) context.onTitle((lastTitle = title))
    },
    onDirty: (dirty) => {
      if (dirty !== lastDirty) context.onDirty((lastDirty = dirty))
    },
  }
  const app = mount(Editor, { target: container, props: { doc, config } })
  flushSync()

  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    if (active === entry) active = null
    void unmount(app)
    closeOverlays()
    ui.dialog = null
    ui.presenting = false
    editor.loadDoc(createDocument(DEFAULT_BLANK))
    container.replaceChildren()
  }
  const entry = { dispose }
  active = entry

  // A new design keeps one ID for its whole life, like every other editor's documents.
  const fileId = context.file?.id ?? crypto.randomUUID()
  return {
    async save(): Promise<OfficeFile> {
      const bytes = new TextEncoder().encode(serializeDoc(editor.doc))
      editor.markSaved()
      return {
        id: fileId,
        name: context.file?.name ?? oabFileName(editor.doc.name),
        bytes,
        mimeType: OAB_MIME,
        lastModified: Date.now(),
      }
    },
    dispose,
    focus() {
      container.querySelector<HTMLElement>('.oab-viewport')?.focus({ preventScroll: true })
    },
    setLang,
    setTheme,
    setAi() {
      // no AI control in this editor yet; the agent surface comes in phase 9
    },
  }
}
