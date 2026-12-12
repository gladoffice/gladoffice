// SPDX-License-Identifier: Apache-2.0
/**
 * Code elements in exported pages (docs/spec/code-layer.md, 7, Websites): which run in one
 * export, worked out before its pages are rendered (render.ts marks them), and the runtime's
 * text (`site.gen.js`), written into the page script of each page whose markup has one
 * (shells.ts).
 */
import type { ArtboardDocument, CodeElement } from '../types'
import { forEachElement } from '../utils/pages'

/** the same text for every export: loaded once */
let text: string | undefined

/** each running element's `data-code-run` value, by id: those this device trusts */
export async function codeToRun(doc: ArtboardDocument): Promise<Map<string, string>> {
  const found: CodeElement[] = []
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'code') found.push(el)
    })
  const running = new Map<string, string>()
  if (!found.length) return running
  const [{ trustedCode }, { codeInit, runnable }] = await Promise.all([
    import('./trust.svelte'),
    import('./model'),
  ])
  for (const el of found)
    if (runnable(el) && (await trustedCode(el)))
      running.set(el.id, JSON.stringify({ init: codeInit(el, 1), posterTime: el.posterTime ?? 0 }))
  if (running.size) text ??= (await import('./site.gen.js?raw')).default
  return running
}

/**
 * The runtime and its start, for the end of a page script that defines `MOTION` (a folder
 * export wraps each script in a function of its own, so a separate script would not see it);
 * it starts the code of its own page section only (a multipage single file has one per page).
 * '' for a page without running code.
 */
export function codeSiteStart(markup: string): string {
  if (!text || !markup.includes('data-code-run=')) return ''
  return `${text.replace(/<\/script/gi, '<\\/script')}
gladofficeCodeSite.runSiteCode((document.currentScript && document.currentScript.closest('[data-html-page]')) || document, MOTION !== 'full');`
}
