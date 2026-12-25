// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D editor kind (docs/spec/scene3d.md, The editor): opens a model or a scene, or starts
 * an empty scene with the neutral light rig, in a normal tab with the shared File menu and
 * Quick access. GLB is its format: another file opens as a new scene holding that model and
 * saves as GLB beside the original, as Audio does for formats it does not write.
 */
import { mount, unmount } from 'svelte'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'
import { agentRender, editorAgent, ownLibrary } from './agent'
import { SceneController } from './controller.svelte'
import {
  OTHER_ANIMATIONS,
  agentRecipes,
  createDoc,
  exportModel,
  openDoc,
  sceneEdits,
  type SceneDocLike,
} from './core'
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
  // a file that is not GLB (a .gltf too) becomes a GLB scene beside it
  let converted = Boolean(original && !/\.glb$/i.test(name))
  if (converted) name = `${base(name)}.glb`
  // in no file yet, whatever its history says (docs/spec/shell.md, Quick access)
  let unkept = !!context.unsaved
  const untitledId = crypto.randomUUID()

  const props = $state({
    controller: undefined as unknown as SceneController,
    unsaved: converted || unkept,
    canUndo: false,
    canRedo: false,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
  })
  const report = () => {
    props.canUndo = doc.canUndo
    props.canRedo = doc.canRedo
    props.unsaved = doc.dirty || converted || unkept
  }
  // the scene's revision for the shell: one more on every change, an undo and a redo included
  // (docs/spec/shell.md, Save state); a converted file is a change from the file opened
  const edits = sceneEdits(doc, context, converted ? 1 : 0)
  // the last Save capture: its revision and the history step it holds
  let captured: { rev: number; step: number } | undefined
  const controller = new SceneController(doc, report)
  controller.strings = strings
  controller.lang = context.lang
  controller.title = base(name)
  controller.exportFile = (file) => context.exportFile(file)
  controller.onBusy = (running) => context.onBusy?.(running ? controller.t('renderWorking') : null)
  // a file with parts a save leaves out is never saved over unasked; a linked tab's model goes
  // back into its design, which asking where would cut it from (scene3d.md, Saving and opening)
  const notKept = original ? (doc.rest?.notKept ?? []) : []
  if (notKept.length) {
    if (!context.linked) context.onSaveAsFirst?.()
    const names = notKept.map((n) => (n === OTHER_ANIMATIONS ? controller.t('otherAnimations') : n))
    controller.message = controller.t(context.linked ? 'notKeptLinked' : 'notKept', {
      name: original!.name,
      list: new Intl.ListFormat(lang).format(names),
    })
  }
  props.controller = controller
  const app = mount(Scene3dEditor, { target: container, props })
  context.onTitle(name)
  if (converted) edits.tell()

  let disposed = false
  // The agent surface, only for a shell-minted mount session (scene3d.md, AI and outside
  // agents); core's `./agent` loads on the dock's first call. Hidden with the dock until a
  // provider is configured.
  const agent = context.agentSessionId
    ? editorAgent(doc, {
        edits,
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
    // the scene, its revision and its step as the queued edits leave it; an edit asked while
    // it is written waits (docs/spec/shell.md, Save state)
    save: (options) =>
      controller.alone(async (): Promise<EditorCapture> => {
        // an agent's operation goes to the document's own queue, not the controller's
        await doc.settled()
        const now = { rev: edits.rev, step: doc.stepId }
        const chosen = FORMATS.find((f) => f.id === options?.format)
        // an export is written under its own name; the scene's file and name stay
        if (chosen?.export)
          return { ...(await controller.committed(() => exported(chosen))), rev: now.rev }
        if (chosen && !name.toLowerCase().endsWith('.glb')) name = `${base(name)}.glb`
        if (!options?.background) captured = now
        if (original && !doc.dirty && !converted && !chosen) return { ...original, rev: now.rev }
        return { ...file(await controller.committed(() => doc.save()), GLB, name), rev: now.rev }
      }),
    saveFormats: () => FORMATS,
    saved(saved: OfficeFile, savedRev?: number) {
      original = saved
      name = saved.name
      converted = unkept = false
      controller.title = base(name)
      // exactly the step the written capture holds; a host without revisions: the current one
      if (savedRev === undefined) doc.markSaved()
      else if (captured?.rev === savedRev) doc.markSaved(captured.step)
      report()
      context.onTitle(name)
    },
    exportFormats: () => EXPORTS,
    async exportAs(id) {
      const as = EXPORTS.find((f) => f.id === id)
      if (!as) throw new Error(`No export ${id}`)
      return controller.alone(() => controller.committed(() => exported(as)))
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
      controller.dispose()
      void unmount(app)
      doc.dispose()
    },
  }
}
