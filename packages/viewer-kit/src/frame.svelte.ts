// SPDX-License-Identifier: Apache-2.0
/** The viewer's tab as an editor of the shell (docs/spec/viewers.md, The viewer frame). */
import { mount, unmount } from 'svelte'
import { isBrowserLimit } from '@gladoffice/platform/browser-limit'
import type {
  AgentErrorCode,
  AgentSurface,
  EditorCapture,
  EditorContext,
  EditorHandle,
  OfficeFile,
  Reply,
} from '@gladoffice/platform'
import type { HostedAgentSurface } from '@gladoffice/platform/agent-surface'
import { renameTo, type Converter, type Viewer } from './index'
import ViewerTab from './ViewerTab.svelte'

/** the viewers, each with its kind colour (docs/spec/shell.md, Kind colours) */
type ViewerKind =
  | 'ebook'
  | 'archive'
  | 'font'
  | 'email'
  | 'calendar'
  | 'notebook'
  | 'video'
  | 'model'
  | 'hex'
  | 'paged'
  | 'cad'

/**
 * The agent surface, loaded with its first call (docs/spec/viewers.md, AI): the agent
 * module and the viewer's reader stay out of the viewer's first open.
 */
function lazyAgent(load: () => Promise<HostedAgentSurface<never>>) {
  let loading: Promise<HostedAgentSurface<never>> | undefined
  let disposed = false
  const surface = () =>
    (loading ??= load().then(
      (loaded) => {
        if (disposed) loaded.dispose()
        return loaded
      },
      (error: unknown) => {
        loading = undefined
        throw error
      },
    ))
  const fail = <T>(code: AgentErrorCode, message: string): Reply<T> => ({
    ok: false,
    code,
    message,
  })
  const run =
    <K extends keyof AgentSurface>(key: K) =>
    async (...args: Parameters<NonNullable<AgentSurface[K]>>) => {
      if (disposed) return fail('disposed', 'The viewer was closed.')
      let loaded
      try {
        loaded = await surface()
      } catch {
        return fail('unsupported', 'The viewer could not load its AI tools.')
      }
      return (loaded[key] as (...a: typeof args) => Promise<unknown>)(...args)
    }
  const agent = {
    inspect: run('inspect'),
    beginRun: run('beginRun'),
    execute: run('execute'),
    endRun: run('endRun'),
    undoRun: run('undoRun'),
    assess: run('assess'),
  } as AgentSurface
  return {
    agent,
    dispose() {
      disposed = true
      void loading?.then((loaded) => loaded.dispose()).catch(() => {})
    },
  }
}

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
  const file = context.file
  if (!file) throw new Error('A viewer opens a file')
  const original: OfficeFile = file
  let viewer: Viewer
  try {
    viewer = await open(original, context)
  } catch (error) {
    // the tab's failure panel; with no viewer to hand back, the mount rejects as well
    context.onOpenFailed?.(
      error instanceof Error ? error.message : String(error),
      isBrowserLimit(error),
    )
    throw error
  }
  const props = $state({
    kind,
    lang: context.lang,
    actions: Boolean(viewer.mountActions),
    saves: Boolean(viewer.edits),
    // a viewer with no converters has nothing to save as
    saveAs: viewer.converters.length > 0 || Boolean(viewer.edits),
    onSave: () => context.request?.('save'),
    onOpen: () => context.request?.('open'),
    onSaveAs: () => context.request?.('save-as'),
  })
  const app = mount(ViewerTab, { target: container, props })
  const content = container.querySelector<HTMLElement>('[data-viewer-content]')!
  const actions = container.querySelector<HTMLElement>('[data-viewer-actions]')
  const cleanups = [viewer.mount(content)]
  if (actions && viewer.mountActions) cleanups.push(viewer.mountActions(actions))
  context.onTitle(original.name)

  /** the converted file, named after the original with the format's first extension */
  async function converted(
    converter: Converter,
    onProgress?: (done: number, total: number) => void,
    ask = false,
  ): Promise<EditorCapture> {
    const result = await converter.convert({ ...(onProgress ? { onProgress } : {}), ask })
    // not `instanceof Uint8Array`: bytes made in another realm (Node vs jsdom, an iframe) fail it
    const { bytes, notices } = ArrayBuffer.isView(result) ? { bytes: result } : result
    return {
      id: original.id,
      name: renameTo(original.name, converter.extensions[0]!),
      bytes,
      mimeType: converter.mimeType,
      lastModified: Date.now(),
      ...(notices?.length ? { notices } : {}),
    }
  }

  const reader = viewer.reader?.bind(viewer)
  const ai =
    reader &&
    lazyAgent(async () => {
      const [{ viewerAgent }, loaded] = await Promise.all([import('./agent'), reader()])
      return viewerAgent(kind, loaded, viewer.converters, {
        name: original.name,
        convert: converted,
        exportFile: (file) => context.exportFile(file),
      })
    })

  return {
    ...(ai ? { agent: ai.agent } : {}),
    async save(options) {
      const converter = viewer.converters.find((c) => c.id === options?.format)
      // dated now, by which a window tells whose recovery copy is the later
      if (!converter)
        return viewer.edits
          ? { ...original, ...viewer.edits.capture(), lastModified: Date.now() }
          : original
      const progress = options?.onProgress
      // not `copy`: the shell writes every viewer Save As as a copy (save.ts, isCopy)
      const ask = !options?.background && !options?.agent
      return converted(converter, progress && (() => progress()), ask)
    },
    saveFormats: () =>
      viewer.converters.map(({ id, extensions, mimeType, notice }) => ({
        id,
        extensions,
        mimeType,
        ...(notice ? { notice } : {}),
      })),
    focus: () => viewer.focus?.(),
    ...(viewer.edits
      ? {
          undo: () => viewer.edits!.undo(),
          redo: () => viewer.edits!.redo(),
          setReadOnly: (readOnly) => viewer.edits!.setReadOnly(readOnly),
        }
      : {}),
    // the tab's playback control (docs/spec/shell.md, Playback control on the tab)
    ...(viewer.playback ? { playback: (command) => viewer.playback?.(command) } : {}),
    // a viewer has no AI controls of its own: the shell's dock is the only one
    setAi() {},
    setLang(lang) {
      props.lang = lang
      viewer.setLang?.(lang)
    },
    dispose() {
      ai?.dispose()
      for (const cleanup of cleanups) cleanup()
      void unmount(app)
    },
  }
}
