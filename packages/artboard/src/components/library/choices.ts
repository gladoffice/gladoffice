// SPDX-License-Identifier: Apache-2.0
// What the template library's preview offers in an editor (docs/spec/template-semantics.md,
// Keeping content, The choice): one "Use this template" for an empty document, else the ways
// to use the template with this document. Pure; `templates.ts` applies the chosen one.
import type { ArtboardDocument, Template } from '../../types'
import { resolveKind } from '../../export/html/kind'
import { holdsContent, keepsContent } from '../../utils/take-template'

/**
 * keep, keep-page: the template's design keeping the content (every page, this one); page,
 * add, design: the template's pages with their sample content (in place of this page, after
 * it, in place of the whole document); new: the template as a new document in a new tab
 */
export type TemplateMode = 'keep' | 'keep-page' | 'page' | 'add' | 'design' | 'new'

export interface TemplateChoice {
  id: TemplateMode
  /** English, translated where shown */
  label: string
  hint?: { text: string; params?: Record<string, string | number> }
  /** the default (Enter) */
  primary?: boolean
  /** replaces the whole document: the danger colour, never a fill */
  danger?: boolean
}

/**
 * The choices for `template` on `doc`: none when the document takes it whole without asking
 * (an empty document, a deck of empty placeholders under a presentation template), so the
 * preview keeps its one "Use this template". `newFile`: the host opens new documents.
 */
export function templateChoices(
  doc: ArtboardDocument,
  template: Pick<Template, 'category' | 'width' | 'height'>,
  newFile: boolean,
): TemplateChoice[] {
  if (!doc.pages.some((p) => p.elements.length > 0)) return []
  const keep = keepsContent(doc, template.category)
  const kind = resolveKind(doc)
  const differs = template.width !== doc.width || template.height !== doc.height
  const fitted = differs ? { text: 'Laid out to fit your current size' } : undefined
  const resized = differs
    ? {
        text: 'Changes the size to {width} × {height} px',
        params: { width: template.width, height: template.height },
      }
    : undefined
  const keeps = { text: 'Keeps your content' }
  const newChoice: TemplateChoice[] = newFile ? [{ id: 'new', label: 'New file' }] : []
  if (kind === 'deck' && template.category === 'presentation') {
    if (!doc.pages.some((p) => holdsContent(p.elements))) return []
    return [
      { id: 'keep', label: 'Apply to every slide', primary: true, hint: keeps },
      { id: 'keep-page', label: 'Apply to this slide', hint: keeps },
      { id: 'add', label: 'Add as new pages', ...(fitted ? { hint: fitted } : {}) },
      {
        id: 'design',
        label: 'Use the template’s sample content',
        danger: true,
        hint: resized ?? { text: 'Replaces every slide' },
      },
      ...newChoice,
    ]
  }
  const pages = doc.pages.length > 1
  // a video takes a template whole or opens it as a new file (docs/spec/video.md, 1)
  const video = kind === 'video'
  return [
    ...(keep && pages
      ? [{ id: 'keep' as const, label: 'Apply to every page', primary: true, hint: keeps }]
      : []),
    ...(keep
      ? [{ id: 'keep-page' as const, label: 'Apply to this page', primary: !pages, hint: keeps }]
      : []),
    ...(video
      ? []
      : [
          {
            id: 'page' as const,
            label: 'Replace the current page',
            primary: !keep,
            ...(fitted ? { hint: fitted } : {}),
          },
          { id: 'add' as const, label: 'Add as new pages', ...(fitted ? { hint: fitted } : {}) },
        ]),
    {
      id: 'design',
      label: 'Replace the whole design',
      danger: true,
      ...(resized ? { hint: resized } : {}),
    },
    ...newChoice,
  ]
}
