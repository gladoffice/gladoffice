// SPDX-License-Identifier: Apache-2.0
import { t } from '../../i18n'
import { editor, findElement } from '../../store/editorStore.svelte'
import { keepsText } from '../../text/keeps-text'
import type { CanvasElement } from '../../types'
import { toastWithUndo } from '../actions'
import { errorToast } from '../overlays.svelte'

/** Convert to outlines (docs/spec/editors/design-formatting.md) */
export async function outlineText(id: string) {
  const { page } = editor
  const el = findElement(page, id)
  if (el?.type !== 'text') return
  const stays = () =>
    errorToast(
      t('This text stays text: its font or its formatting cannot be converted to outlines.'),
    )
  if (keepsText(el)) return stays()
  const from = JSON.stringify(el)
  const { pageShapes } = await import('../../text/page-shapes')
  const made = await pageShapes(el)
  if ('missing' in made) return stays()
  // the text was edited or deleted while its fonts were read
  const now = editor.doc.pages.find((p) => p.id === page.id)
  if (!now || JSON.stringify(findElement(now, id)) !== from) return
  editor.mapApart((doc) => {
    const into = (list: CanvasElement[]): boolean =>
      list.some((item, i) => {
        if (item.id === id) list[i] = made
        return item.id === id || (item.type === 'group' && into(item.children))
      })
    into(doc.pages.find((p) => p.id === page.id)!.elements)
  })
  toastWithUndo(t('The text is a shape now.'))
}
