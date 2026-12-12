// SPDX-License-Identifier: Apache-2.0
/**
 * Code elements in exported pages (docs/spec/code-layer.md, 7, Websites): which run, worked
 * out before the pages are rendered (render.ts marks them), and the runtime's text
 * (`site.gen.js`), written once into each page whose markup has one (shells.ts).
 */
import type { ArtboardDocument, CodeElement } from '../types'
import { forEachElement } from '../utils/pages'

let text: string | undefined
/** each running element's `data-code-run` value, by id */
let running = new Map<string, string>()

/** settles which of `doc`'s code elements run in its export: those trusted on this device */
export async function loadCodeSite(doc: ArtboardDocument): Promise<void> {
  const found: CodeElement[] = []
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'code') found.push(el)
    })
  running = new Map()
  if (!found.length) return
  const [{ codeDigest, isTrusted }, { codeInit, runnable }] = await Promise.all([
    import('./trust.svelte'),
    import('./model'),
  ])
  for (const el of found)
    if (runnable(el) && isTrusted(await codeDigest(el.src)))
      running.set(el.id, JSON.stringify({ init: codeInit(el, 1), posterTime: el.posterTime ?? 0 }))
  if (running.size) text ??= (await import('./site.gen.js?raw')).default
}

/** the `data-code-run` value of a running element, or undefined */
export const codeRun = (id: string): string | undefined => running.get(id)

/** the runtime's script for a page whose markup has running code; '' otherwise */
export function codeSiteScript(markup: string): string {
  if (!text || !markup.includes('data-code-run=')) return ''
  const safe = text.replace(/<\/script/gi, '<\\/script')
  return `\n<script>${safe}\ngladofficeCodeSite.runSiteCode(document, typeof MOTION === 'string' && MOTION !== 'full');</script>`
}
