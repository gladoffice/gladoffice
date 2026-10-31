// SPDX-License-Identifier: Apache-2.0
/**
 * The live preview's renders, one per language of the template (docs/spec/styles-site.md,
 * Languages of the preview, Renders): the template as the app opens it in that language
 * (the app's own `readerTranslation` and `applyTranslation`), and the hash a render is
 * kept by.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readerTranslation } from '../../../packages/templates/scripts/build-translations.mjs'
import { applyTranslation } from '../../../packages/templates/scripts/translations-core.mjs'
import { TEMPLATES } from '../src/lib/paths.mjs'
import { previewLangs } from '../src/lib/preview.mjs'

/** bump to redo every render after a renderer change */
const RENDER_VERSION = 1

/** A render's hash: of the renderer's version and what it was made from. */
export function renderHash(...parts) {
  const hash = createHash('sha256').update(String(RENDER_VERSION))
  for (const part of parts) hash.update(part)
  return hash.digest('hex').slice(0, 16)
}

/**
 * @typedef {{ lang: string, uiLang: string, hash: string, doc: () => any }} PreviewVariant
 * The template's own text (keyed by the template alone, as before 2026-10-31), then each
 * translation the catalogue lists and the app can load (keyed by the template and the
 * translation the app applies: zh-TW's covers zh and zh-TW's own sizes). `doc` reads the
 * template again, so a long run does not hold every template.
 * @param {{ id: string, lang?: string, tr?: string[] }} meta the catalogue entry
 * @param {{ root?: string }} [options] the templates package (tests use a copy)
 * @returns {Promise<PreviewVariant[]>}
 */
export async function previewVariants(meta, { root = TEMPLATES } = {}) {
  const file = join(root, 'templates', `${meta.id}.json`)
  const bytes = readFileSync(file)
  const template = JSON.parse(bytes.toString('utf8'))
  const read = () => JSON.parse(readFileSync(file, 'utf8'))
  const [own, ...translated] = previewLangs(meta)
  /** @type {PreviewVariant[]} */
  const out = [{ lang: own, uiLang: 'en', hash: renderHash(bytes), doc: read }]
  for (const lang of translated) {
    const tr = await readerTranslation(template, lang, root)
    // the app leaves a template whose translation it cannot load in its own text
    if (!tr) continue
    out.push({
      lang,
      uiLang: lang,
      hash: renderHash(bytes, '\0', lang, '\0', JSON.stringify(tr)),
      doc: () => applyTranslation(read(), tr, lang),
    })
  }
  return out
}
