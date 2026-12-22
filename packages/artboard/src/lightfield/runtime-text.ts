// SPDX-License-Identifier: Apache-2.0
/**
 * The light field runtime's text for exported pages (docs/spec/editors/design-objects.md,
 * Light fields): `runtime.gen.js`, loaded with `import()` only for a document that has a
 * light field, then written once into each page whose markup has one.
 */
import type { ArtboardDocument } from '../types'
import { forEachElement } from '../utils/pages'

let text: string | undefined

export function hasLightField(doc: ArtboardDocument): boolean {
  let any = false
  for (const page of doc.pages)
    forEachElement(page, (el) => void (any ||= el.type === 'lightfield'))
  return any
}

/** loads the runtime's text (once) */
export async function loadLightFieldRuntime(): Promise<void> {
  text ??= (await import('./runtime.gen.js?raw')).default
}

/**
 * The runtime's script for a page whose `markup` has a light field (`data-field`); '' otherwise,
 * or before the runtime has loaded. It works out the motion level itself (`level`, the
 * expression behind the page script's `MOTION`): a website folder and a single file of several
 * pages run each script in a function of its own, where another script's variables are out of
 * sight. It stays a script of its own so a folder holds the runtime once for all its pages, and
 * starts only its own page's fields (a single file of several pages has one script per page).
 */
export function lightFieldScript(markup: string, level: string): string {
  if (!text || !markup.includes('data-field=')) return ''
  const safe = text.replace(/<\/script/gi, '<\\/script')
  return `\n<script>${safe}\nartboardLightFields((${level}) !== 'full', document.currentScript && document.currentScript.closest('[data-html-page]'));</script>`
}
