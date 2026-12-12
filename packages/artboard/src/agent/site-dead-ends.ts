// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument, CanvasElement, Page } from '../types'

interface DeadEnd {
  code: 'form_unsent' | 'cta_no_target'
  ids: string[]
  message: string
  fix: string
}

const linked = (el: CanvasElement): boolean =>
  !!el.link ||
  (el.type === 'text' && !!el.paragraphs?.some((p) => p.runs.some((r) => r.href))) ||
  (el.type === 'group' && el.children.some(linked))

/**
 * A website page's dead ends (docs/spec/editors/website-app.md, Form submission and Dead
 * ends), which `design check` and the HTML export both name: form controls with a button
 * control while the site has no form address, and a button (role cta) that goes nowhere.
 */
export function pageDeadEnds(doc: ArtboardDocument, page: Page): DeadEnd[] {
  if ((doc.kind ?? 'design') !== 'site') return []
  const forms: string[] = []
  let sends = false
  const buttons: CanvasElement[] = []
  const walk = (els: CanvasElement[], inLink: boolean) => {
    for (const el of els) {
      if (!el || el.hidden) continue
      if (el.type === 'form') {
        forms.push(el.id)
        sends ||= el.control === 'button'
      }
      if (el.role === 'cta' && !inLink && !linked(el)) buttons.push(el)
      else if (el.type === 'group') walk(el.children, inLink || !!el.link)
    }
  }
  walk(page.elements, false)
  const out: DeadEnd[] = []
  // only a button control sends (the export makes it the submit), so a page of inputs and
  // results alone, such as a calculator, never meant to send
  if (sends && !doc.site?.form?.action)
    out.push({
      code: 'form_unsent',
      ids: forms,
      message: `the form has nowhere to send: the site has no form address, so its ${forms.length} control(s) send nothing`,
      fix: 'set where forms send: setSiteSettings {"form": {"action": "https://…" or "mailto:…"}}',
    })
  for (const el of buttons) {
    const text = (el.type === 'text' ? el.text : textIn(el)).trim().slice(0, 40)
    out.push({
      code: 'cta_no_target',
      ids: [el.id],
      message: `the button${text ? ` "${text}"` : ''} goes nowhere: it exports as a button that does nothing`,
      fix: `give it a target: setLink {"id": "${el.id}", "link": {"url": "https://…"}}, {"page": <page id>} or {"page": <page id>, "element": <section id>} for a section such as the form`,
    })
  }
  return out
}

const textIn = (el: CanvasElement): string =>
  el.type === 'text' ? el.text : el.type === 'group' ? el.children.map(textIn).join(' ') : ''
