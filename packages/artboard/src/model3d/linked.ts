// SPDX-License-Identifier: Apache-2.0
/**
 * Edit in 3D editor (docs/spec/scene3d-embed.md, Insert and properties): the model's GLB in
 * a linked tab, the picture's linked tab (`../media/linked`) for a 3D model; a Save there
 * puts the new GLB back by the element's id in one undo step, keeping the camera, and the
 * poster is drawn again. Loaded on use.
 */
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { editor, findElement } from '../store/editorStore.svelte'
import { t } from '../i18n'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { elementById } from '../media/linked'
import type { Model3dElement } from '../types'
import { MODEL3D_MIME } from './camera'
import { glbBounds, glbBytes, glbJson } from '@gladoffice/scene3d-core/embed'

type OpenLinked = NonNullable<EditorContext['openLinked']>

function model3dById(id: string): Model3dElement | undefined {
  const found = elementById(id)
  return found?.type === 'model3d' ? found : undefined
}

/** Open the 3D model `id` in a linked tab. */
export function openLinkedModel3d(openLinked: OpenLinked, id: string): void {
  const element = model3dById(id)
  const bytes = element && glbBytes(element.src)
  if (!element || !bytes) return
  const stem = (element.name ?? '').replace(/[/\\?%*:|"<>]/g, '').trim() || t('3D model')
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
      if (!model3dById(id)) return 'gone'
      // only a GLB comes back into the element
      if (!glbJson(saved.bytes)) return 'saved'
      const src = bytesToDataUrl(saved.bytes, MODEL3D_MIME)
      editor.mapDocument((doc) => {
        for (const page of doc.pages) {
          const target = findElement(page, id)
          if (target?.type !== 'model3d') continue
          target.src = src
          target.bounds = glbBounds(saved.bytes, target.matrix)
          delete target.poster
          delete target.posterOf
        }
      })
      return 'saved'
    },
  })
}
