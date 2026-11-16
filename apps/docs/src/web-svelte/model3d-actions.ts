// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D picture's commands (docs/spec/docs-model3d.md, Editor): Insert › 3D model, Turn,
 * the views, Replace model and Edit in 3D editor. Loaded on use, with the 3D core.
 */
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import { insertImageFromDataUrl } from '@gladoffice/docs-core/editor/image-actions'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { isModel3dPicture, model3dOf, type DocModel3d } from '@gladoffice/docs-core/model3d/picture'
import { changeModel3d, drawModel3dPoster } from '@gladoffice/docs-core/model3d/poster'
import {
  fitCamera,
  glbBounds,
  glbBytes,
  glbJson,
  MODEL3D_MIME,
  posterKeyOf,
  type Model3dCamera,
  type Model3dView,
} from '@gladoffice/scene3d-core/embed'
import { readModelFile } from '@gladoffice/scene3d-core/embed/file'
import type { Model3dCommand } from '../renderer/picture-tab-actions'
import { drawModel3d } from '../renderer/model3d-draw'
import { dispatchToHidden } from './hidden-dispatch'
import Model3dTurn from './Model3dTurn.svelte'

/** the largest 3D picture Insert makes, CSS px (4:3) */
const INSERT_WIDTH = 480

/** a model file as a GLB data URL and its bounds; an error names the file */
async function modelOfFile(file: File): Promise<Pick<DocModel3d, 'src' | 'bounds'>> {
  try {
    const { glb, bounds } = await readModelFile(file)
    return { src: `data:${MODEL3D_MIME};base64,${toBase64(glb)}`, bounds }
  } catch {
    throw new Error(t('ribbon3dImportFailed', { name: file.name }))
  }
}

/**
 * Insert › 3D model: a 3D picture from `file` at the caret, its poster drawn first.
 * @public Insert.svelte reaches it through `import()`
 */
export async function insertModel3dFile(
  editor: Editor,
  file: File,
  isCurrent: () => boolean,
  contentWidthPx = 620,
): Promise<boolean> {
  const { src, bounds } = await modelOfFile(file)
  const width = Math.round(Math.min(INSERT_WIDTH, contentWidthPx))
  const height = Math.round((width * 3) / 4)
  const camera = fitCamera(bounds, width / height)
  const model: DocModel3d = { src, bounds, camera }
  const base64 = await drawModel3dPoster(model, width, height, drawModel3d)
  if (!isCurrent()) return false
  return insertImageFromDataUrl(
    editor,
    `data:image/png;base64,${base64}`,
    file.name.replace(/\.[^.]+$/, '') || t('ribbon3dModel'),
    isCurrent,
    {
      widthPx: width,
      heightPx: height,
      attrs: { model3d: { ...model, posterOf: posterKeyOf(camera, width / height) } },
    },
  )
}

const aspectAt = (editor: Editor, pos: number) => {
  const attrs = editor.state.doc.nodeAt(pos)?.attrs ?? {}
  const w = Number(attrs.imageWidthPx) || 0
  const h = Number(attrs.imageHeightPx) || 0
  return w > 0 && h > 0 ? w / h : 1
}

interface Model3dCommandContext {
  editor: Editor
  /** the 3D picture's place */
  pos: number
  canEdit(): boolean
  openLinked?: EditorContext['openLinked']
  /** a file picked in the click (Replace model) */
  file?: Promise<File | null>
  report(error: unknown): void
}

/** one of the Picture tab's 3D model commands on the picture at `pos` */
export async function runModel3dCommand(
  command: Model3dCommand,
  ctx: Model3dCommandContext,
): Promise<void> {
  const { editor, pos } = ctx
  if (!ctx.canEdit() || !isModel3dPicture(editor.state.doc.nodeAt(pos))) return
  try {
    if (command === 'turn') return startTurn(editor, pos, ctx.canEdit)
    if (command === 'edit') {
      if (ctx.openLinked) openLinkedModel3d(ctx.openLinked, editor, pos, ctx.canEdit)
      return
    }
    if (command === 'replace') {
      const file = await ctx.file
      if (!file || !ctx.canEdit()) return
      const { src, bounds } = await modelOfFile(file)
      await changeModel3d(
        editor,
        pos,
        // another model: the old one's transform and Word parts no longer apply
        () => ({ src, bounds, camera: fitCamera(bounds, aspectAt(editor, pos)) }),
        drawModel3d,
      )
      return
    }
    const view: Model3dView = command === 'reset' ? 'threeQuarter' : command
    await changeModel3d(
      editor,
      pos,
      (m) => ({ ...m, camera: fitCamera(m.bounds, aspectAt(editor, pos), view) }),
      drawModel3d,
    )
  } catch (error) {
    ctx.report(error)
  }
}

let turning: { end(): void } | null = null

/**
 * Turn: a live view over the 3D picture; drag turns, the wheel moves nearer or farther.
 * Done, Escape or a click outside ends it, and the camera and its poster change in one undo
 * step. Without WebGL the turn ends and nothing changes.
 */
export function startTurn(editor: Editor, pos: number, canEdit: () => boolean): void {
  turning?.end()
  const node = editor.state.doc.nodeAt(pos)
  const model = model3dOf(node?.attrs)
  const dom = editor.view.nodeDOM(pos)
  const picture =
    dom instanceof HTMLElement ? dom.querySelector<HTMLElement>('img.doc-protected-img') : null
  const glb = model && glbBytes(model.src)
  if (!node || !model || !picture || !glb || !canEdit()) return
  const target = document.body.appendChild(document.createElement('div'))
  let ended = false
  const end = (camera: Model3dCamera | null) => {
    if (ended) return
    ended = true
    turning = null
    void unmount(instance)
    target.remove()
    if (!camera || JSON.stringify(camera) === JSON.stringify(model.camera) || !canEdit()) return
    void changeModel3d(editor, pos, (m) => ({ ...m, camera }), drawModel3d).catch(() => {})
  }
  const instance = mount(Model3dTurn, {
    target,
    props: {
      glb,
      camera: model.camera,
      ...(model.matrix ? { matrix: model.matrix } : {}),
      picture,
      doneLabel: t('ribbon3dDone'),
      onEnd: end,
    },
  })
  turning = { end: () => end(null) }
}

/**
 * Edit in 3D editor: the GLB in a linked tab; its Save puts the new GLB back in the picture
 * at its place now (followed through every change), keeping the camera; the poster is then
 * drawn again.
 */
export function openLinkedModel3d(
  openLinked: NonNullable<EditorContext['openLinked']>,
  editor: Editor,
  position: number,
  canEdit: () => boolean,
): void {
  const node = editor.state.doc.nodeAt(position)
  const model = model3dOf(node?.attrs)
  const bytes = model && glbBytes(model.src)
  if (!node || !bytes) return
  let at = position
  // the picture's place after each change (assoc -1: an undone deletion lands on it again)
  const follow = ({
    transaction,
  }: {
    transaction: { mapping: { map(pos: number, assoc?: number): number } }
  }) => {
    at = transaction.mapping.map(at, -1)
  }
  editor.on('transaction', follow)
  editor.on('destroy', () => editor.off('transaction', follow))
  const stem =
    String(node.attrs.label ?? '')
      .replace(/[/\\?%*:|"<>]/g, '')
      .trim() || t('ribbon3dModel')
  const name = `${stem}.glb`
  const file: OfficeFile = {
    id: crypto.randomUUID(),
    name,
    bytes,
    mimeType: MODEL3D_MIME,
    lastModified: Date.now(),
  }
  openLinked(file, {
    label: name,
    async save(saved) {
      const current = editor.isDestroyed ? null : editor.state.doc.nodeAt(at)
      const now = model3dOf(current?.attrs)
      if (!current || !now || !canEdit() || !editor.isEditable) return 'gone'
      // only a GLB comes back into the picture
      if (!glbJson(saved.bytes)) return 'saved'
      const next: DocModel3d = {
        ...now,
        src: `data:${MODEL3D_MIME};base64,${toBase64(saved.bytes)}`,
        bounds: glbBounds(saved.bytes, now.matrix),
      }
      // the poster is stale now: Model3dPictures draws it again
      delete next.posterOf
      dispatchToHidden(
        editor,
        closeHistory(editor.state.tr).setNodeMarkup(at, undefined, {
          ...current.attrs,
          model3d: next,
        }),
      )
      return 'saved'
    },
  })
}
