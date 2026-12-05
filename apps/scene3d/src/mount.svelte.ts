// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D editor kind (docs/spec/scene3d.md, The editor): opens a model or a scene, or starts
 * an empty scene with the neutral light rig, in a normal tab with the shared File menu and
 * Quick access. GLB is its format: another file opens as a new scene holding that model and
 * saves as GLB beside the original, as Audio does for formats it does not write.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile, SaveFormat } from '@gladoffice/platform'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { agentRender, editorAgent, ownLibrary } from './agent'
import { SceneController } from './controller.svelte'
import { agentRecipes, createDoc, exportModel, openDoc, type SceneDocLike } from './core'
import { stringsFor, text, uiLang } from './i18n'
import Scene3dEditor from './Scene3dEditor.svelte'
import { EXPORTS, FORMATS, GLB } from './formats'

const base = (name: string) => name.replace(/\.[^.]+$/, '')
/** the template a new tab opens with to show the sample scenes (scene3d.md, New from template) */
const SCENE_LIST = 'scenes'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
  const lang = uiLang(context.lang)
  const strings = await stringsFor(lang)
  const open = async (bytes: Uint8Array, fileName: string): Promise<SceneDocLike> => {
    try {
      // a newer GladOffice's scene is never saved over (docs/spec/scene3d.md, Saving and opening)
      return await openDoc(bytes, fileName, {
        onNewerMinor: (newer) => {
          context.onSaveAsFirst?.()
          context.onImportReport?.({ compat: [], items: [], newer })
        },
        onNewer: (newer) => {
          context.onSaveAsFirst?.()
          context.onNewerFormat?.(newer)
        },
      })
    } catch (error) {
      throw new Error(
        text(strings, lang, 'cannotOpen', {
          name: fileName,
          error: error instanceof Error ? error.message : String(error),
        }),
        { cause: error },
      )
    }
  }
  let doc: SceneDocLike
  /** a sample scene's name: it opens untitled, named after the scene */
  let sample: string | undefined
  if (original) doc = await open(original.bytes, original.name)
  else {
    // New from template: the sample scene list, loaded only now, over the shell's loading
    // screen; a closed list leaves an empty scene
    let picked = null
    if (context.template === SCENE_LIST) {
      const { pickScene } = await import('./library/scenes')
      context.onOpeningProgress?.(true)
      picked = await pickScene({ target: container, strings, lang: context.lang })
      context.onOpeningProgress?.(false)
    }
    if (picked) {
      sample = `${picked.entry.name}.glb`
      doc = await open(picked.bytes, sample)
    } else doc = createDoc()
  }

  let name = original?.name ?? sample ?? 'Untitled.glb'
  const format =
    FORMATS.find((f) => f.extensions.some((e) => name.toLowerCase().endsWith(`.${e}`))) ?? GLB
  // a file that is not GLB becomes a GLB scene beside it
  let converted = Boolean(original && format !== GLB)
  if (converted) name = `${base(name)}.glb`
  const untitledId = crypto.randomUUID()

  const props = $state({
    controller: undefined as unknown as SceneController,
    unsaved: converted,
    canUndo: false,
    canRedo: false,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
  })
  const report = () => {
    props.canUndo = doc.canUndo
    props.canRedo = doc.canRedo
    const unsaved = doc.dirty || converted
    if (unsaved !== props.unsaved) context.onDirty(unsaved)
    props.unsaved = unsaved
  }
  // a change made while the scene is already unsaved is told too (`report` tells only the
  // turns), so the shell knows a Save already writing does not hold it (shell.md, Saving);
  // heard before the controller's `report`, while `props.unsaved` is still the state before
  let changes = 0
  const stopTelling = doc.onChange(() => {
    changes += 1
    if (props.unsaved && (doc.dirty || converted)) context.onDirty(true)
  })
  /** the last captures handed out, with the number of changes each holds */
  const handedOut: { bytes: Uint8Array; changes: number }[] = []
  const controller = new SceneController(doc, report)
  controller.strings = strings
  controller.lang = context.lang
  controller.title = base(name)
  controller.exportFile = (file) => context.exportFile(file)
  props.controller = controller
  const app = mount(Scene3dEditor, { target: container, props })
  context.onTitle(name)
  if (converted) context.onDirty(true)

  let disposed = false
  // The agent surface, only for a shell-minted mount session (scene3d.md, AI and outside
  // agents); core's `./agent` loads on the dock's first call. Hidden with the dock until a
  // provider is configured.
  const agent = context.agentSessionId
    ? editorAgent(doc, {
        selection: () => controller.selection,
        editable: () => !disposed,
        summary: ({ created, removed }) =>
          [
            created.length ? controller.t('aiAdded', { count: created.length }) : '',
            removed.length ? controller.t('aiRemoved', { count: removed.length }) : '',
          ]
            .filter(Boolean)
            .join(', ') || controller.t('aiChanged'),
        recipes: agentRecipes,
        library: ownLibrary(() => controller.lang),
        // the render tool only where the shell opens new tabs
        ...(context.openNew
          ? {
              render: agentRender(
                () => controller.renderSource(),
                () => controller.title,
                (file) => context.openNew!(file, { background: true }),
              ),
            }
          : {}),
      })
    : undefined

  const file = (bytes: Uint8Array, as: SaveFormat, fileName: string): OfficeFile => ({
    id: original?.id ?? untitledId,
    name: fileName,
    bytes,
    mimeType: as.mimeType,
    lastModified: Date.now(),
  })

  const exported = async (as: SaveFormat) =>
    file(await exportModel(doc, as.id as 'obj' | 'stl'), as, `${base(name)}.${as.extensions[0]}`)

  return {
    async save(options) {
      await controller.idle()
      const chosen = FORMATS.find((f) => f.id === options?.format)
      // an export is written under its own name; the scene's file and name stay
      if (chosen?.export) return exported(chosen)
      if (chosen && !name.toLowerCase().endsWith('.glb')) name = `${base(name)}.glb`
      const held = changes
      const captured =
        original && !doc.dirty && !converted && !chosen
          ? original
          : file(await doc.save(), GLB, name)
      handedOut.push({ bytes: captured.bytes, changes: held })
      if (handedOut.length > 4) handedOut.shift()
      return captured
    },
    saveFormats: () => FORMATS,
    saved(saved: OfficeFile) {
      original = saved
      name = saved.name
      converted = false
      controller.title = base(name)
      // saved only if the written capture holds every change: an edit made while it was
      // written stays unsaved, and the next Save writes it (shell.md, Saving)
      const held = handedOut.find((h) => sameBytes(h.bytes, saved.bytes))
      if (held?.changes === changes) doc.markSaved()
      report()
      context.onTitle(name)
    },
    exportFormats: () => EXPORTS,
    async exportAs(id) {
      const as = EXPORTS.find((f) => f.id === id)
      if (!as) throw new Error(`No export ${id}`)
      await controller.idle()
      return exported(as)
    },
    focus: () => container.querySelector<HTMLElement>('.s3-editor')?.focus(),
    async undo() {
      if (!doc.canUndo) return false
      await controller.undo()
      return true
    },
    async redo() {
      if (!doc.canRedo) return false
      await controller.redo()
      return true
    },
    async setLang(code) {
      controller.strings = await stringsFor(uiLang(code))
      controller.lang = code
    },
    ...(agent ? { agent } : {}),
    dispose() {
      disposed = true
      agent?.dispose()
      stopTelling()
      controller.dispose()
      void unmount(app)
      doc.dispose()
    },
  }
}
