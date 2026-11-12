// SPDX-License-Identifier: Apache-2.0
/** The viewer's tab as an editor of the shell (docs/spec/viewers.md, The viewer frame). */
import { mount, unmount } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { renameTo, type Viewer } from './index'
import ViewerTab from './ViewerTab.svelte'

/** the viewers, each with its kind colour (docs/spec/shell.md, Kind colours) */
type ViewerKind =
  'ebook' | 'archive' | 'font' | 'email' | 'calendar' | 'notebook' | 'video' | 'model' | 'hex'

/**
 * a viewer's tab: `open` reads the file; a failure goes to the shell's failure panel; the
 * File button and the viewer's accents take `kind`'s accent
 */
export async function mountViewer(
  container: HTMLElement,
  context: EditorContext,
  kind: ViewerKind,
  open: (file: OfficeFile, context: EditorContext) => Promise<Viewer>,
): Promise<EditorHandle> {
  const original = context.file
  if (!original) throw new Error('A viewer opens a file')
  let viewer: Viewer
  try {
    viewer = await open(original, context)
  } catch (error) {
    // the tab's failure panel; with no viewer to hand back, the mount rejects as well
    context.onOpenFailed?.(error instanceof Error ? error.message : String(error))
    throw error
  }
  const props = $state({
    kind,
    lang: context.lang,
    actions: Boolean(viewer.mountActions),
    // a viewer with no converters (the hex viewer) has nothing to save as
    saveAs: viewer.converters.length > 0,
    onOpen: () => context.request?.('open'),
    onSaveAs: () => context.request?.('save-as'),
  })
  const app = mount(ViewerTab, { target: container, props })
  const content = container.querySelector<HTMLElement>('[data-viewer-content]')!
  const actions = container.querySelector<HTMLElement>('[data-viewer-actions]')
  const cleanups = [viewer.mount(content)]
  if (actions && viewer.mountActions) cleanups.push(viewer.mountActions(actions))
  context.onTitle(original.name)

  return {
    async save(options) {
      const converter = viewer.converters.find((c) => c.id === options?.format)
      if (!converter) return original
      const progress = options?.onProgress
      const bytes = await converter.convert({ onProgress: progress && (() => progress()) })
      return {
        id: original.id,
        name: renameTo(original.name, converter.extensions[0]!),
        bytes,
        mimeType: converter.mimeType,
        lastModified: Date.now(),
      }
    },
    saveFormats: () =>
      viewer.converters.map(({ id, extensions, mimeType, notice }) => ({
        id,
        extensions,
        mimeType,
        ...(notice ? { notice } : {}),
      })),
    focus: () => viewer.focus?.(),
    setLang(lang) {
      props.lang = lang
      viewer.setLang?.(lang)
    },
    dispose() {
      for (const cleanup of cleanups) cleanup()
      void unmount(app)
    },
  }
}
