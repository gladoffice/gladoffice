// SPDX-License-Identifier: Apache-2.0
// The end of a show whose slides were drawn on (docs/spec/editors/design-slide-tools.md, Slide
// show tools): PowerPoint's question, and the strokes as the Draw tab's ink.
import { t } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import { createShape } from '../../utils/factory'
import { strokeShape } from '../../utils/ink'
import { choiceDialog } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import { showPen } from './ink-look'
import type { ShowStroke } from './tools.svelte'

export async function keepInk(ink: Record<string, ShowStroke[]>): Promise<void> {
  // a recorded talk has the ink itself, unless the microphone went off before the end
  if (ui.talk && !ui.talk.lost) return
  if (!editor.doc.pages.some((page) => ink[page.id]?.length)) return
  const answer = await choiceDialog({
    title: t('Keep your ink annotations?'),
    choices: [
      { id: 'keep', label: t('Keep'), primary: true },
      { id: 'discard', label: t("Don't keep") },
    ],
    unasked: 'keep',
  })
  if (answer !== 'keep') return
  editor.mapApart((doc) => {
    for (const page of doc.pages)
      for (const { d, highlighter } of ink[page.id] ?? [])
        page.elements.push(createShape(strokeShape(d, showPen(highlighter, doc.width))))
  })
}
