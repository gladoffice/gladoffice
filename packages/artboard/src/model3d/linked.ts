// SPDX-License-Identifier: Apache-2.0
/**
 * Edit in 3D editor (docs/spec/scene3d-embed.md, Insert and properties): the model's GLB in
 * a linked tab, as Edit picture in a new tab does for a picture; a Save there puts the new
 * GLB back by the element's id in one undo step, keeping the camera. Loaded on use.
 */
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import { editor, findElement } from '../store/editorStore.svelte'
import { t } from '../i18n'
import type { Model3dElement } from '../types'
import { MODEL3D_MIME } from './camera'
import { glbBounds, glbBytes, glbJson } from './glb'

type OpenLinked = NonNullable<EditorContext['openLinked']>

function model3dById(id: string): Model3dElement | undefined {
  for (const page of editor.doc.pages) {
    const found = findElement(page, id)
    if (found?.type === 'model3d') return found
  }
  return undefined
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
      const src = `data:${MODEL3D_MIME};base64,${toBase64(saved.bytes)}`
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
