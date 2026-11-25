// SPDX-License-Identifier: Apache-2.0
/**
 * The light field runtime's text for exported pages (docs/spec/editors/design-objects.md,
 * Light fields): `runtime.gen.js`, loaded with `import()` only for a document that has a
 * light field, then written once into each page whose markup has one.
 */
import type { ArtboardDocument } from '../types'
import { forEachElement } from '../utils/pages'

let text: string | undefined

/** whether any page of `doc` has a light field */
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
 * The runtime's script for a page whose `markup` has a light field (`data-field`), started at
 * the export's motion level (`MOTION`, the motion runtime's); '' otherwise, or before the
 * runtime has loaded.
 */
export function lightFieldScript(markup: string): string {
  if (!text || !markup.includes('data-field=')) return ''
  const safe = text.replace(/<\/script/gi, '<\\/script')
  return `\n<script>${safe}\nartboardLightFields(typeof MOTION === 'string' && MOTION !== 'full');</script>`
}
