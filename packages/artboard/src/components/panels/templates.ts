// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { Template } from '../../types'
import { editor } from '../../store/editorStore.svelte'
import { t } from '../../i18n'
import { choiceDialog, toast } from '../overlays.svelte'
import { copyPages } from '../../utils/resize'
import { docKindFor } from '../../utils/pages'
import { resolveKind } from '../../export/html/kind'

// ───────────────────────────── template content cache

const templateCache = new Map<string, Template>()
const pendingLoads = new Map<string, Promise<Template>>()

export const cachedTemplate = (id: string) => templateCache.get(id) ?? null

export function fetchTemplate(
  id: string,
  load: (id: string) => Promise<Template>,
): Promise<Template> {
  const cached = templateCache.get(id)
  if (cached) return Promise.resolve(cached)
  let pending = pendingLoads.get(id)
  if (!pending) {
    pending = load(id)
      .then((tpl) => {
        templateCache.set(id, tpl)
        return tpl
      })
      .finally(() => pendingLoads.delete(id))
    pendingLoads.set(id, pending)
  }
  return pending
}

// ───────────────────────────── apply template

type ApplyMode = 'page' | 'add' | 'design'

function applyTemplate(template: Template, mode: ApplyMode) {
  if (mode === 'design') {
    // undoable, unlike loading a new document
    editor.mapDocument((d) => {
      if (d.name === 'Untitled design') d.name = template.name
      d.width = template.width
      d.height = template.height
      d.pages = copyPages(template)
      // the kind decides the editor the file opens in: a deck stays in Slides, a design
      // (or website, or app) in Design
      const kind = docKindFor(template.category)
      if ((resolveKind(d) === 'deck') === (kind === 'deck')) d.kind = kind
    })
    editor.setPageIndex(0)
    editor.fit()
  } else {
    // template pages with fresh ids (links follow), re-laid-out for the open design's size
    editor.insertPages(
      copyPages(template, editor.doc),
      editor.pageIndex,
      mode === 'page' ? { replaceIndex: editor.pageIndex } : {},
    )
  }
}

/** Ask how to use the template when the design already has content. */
export async function chooseAndApply(template: Template) {
  const { doc } = editor
  if (!doc.pages.some((p) => p.elements.length > 0)) {
    applyTemplate(template, 'design')
    return
  }
  const n = template.pages.length
  const differs = template.width !== doc.width || template.height !== doc.height
  const fitted = differs ? t('Laid out to fit your current size') : undefined
  const mode = await choiceDialog<ApplyMode>({
    title: t('Use this template'),
    message: n > 1 ? t('This template has {count} pages.', { count: n }) : undefined,
    choices: [
      { id: 'page', label: t('Replace the current page'), primary: true, hint: fitted },
      { id: 'add', label: t('Add as new pages'), hint: fitted },
      {
        id: 'design',
        label: t('Replace the whole design'),
        hint: differs
          ? t('Changes the size to {width} × {height} px', {
              width: template.width,
              height: template.height,
            })
          : undefined,
      },
    ],
  })
  if (!mode) return
  applyTemplate(template, mode)
  toast(t('Template applied'), { action: { label: t('Undo'), onClick: () => editor.undo() } })
}
