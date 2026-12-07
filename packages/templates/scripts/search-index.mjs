// SPDX-License-Identifier: MIT
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Stager, styleWords, toIndexed } from '@gladoffice/artboard/search/stage-core.mjs'
import {
  buildFingerprint,
  encodeStaged,
  idsFingerprint,
} from '@gladoffice/artboard/search/staged-file.mjs'

/**
 * The template site's search files, numbered in each category catalogue's order.
 * @param {string} srcDir
 * @param {{ categories?: string[] }} options
 * @returns {Map<string, Buffer<ArrayBuffer>>}
 */
export function buildSearchIndexFiles(srcDir, { categories } = {}) {
  const catalog = join(srcDir, 'catalog')
  const files = new Map()
  for (const category of categories ??
    readdirSync(catalog)
      .filter((name) => /^[a-z-]+\.json$/.test(name))
      .map((name) => name.slice(0, -5))) {
    /** @type {import('@gladoffice/artboard/model').TemplateMeta[]} */
    const metas = JSON.parse(readFileSync(join(catalog, category + '.json'), 'utf8'))
    const resources = JSON.parse(readFileSync(join(srcDir, 'search', category + '.json'), 'utf8'))
    const stager = new Stager()
    const texts = metas.map((meta, i) => {
      const text = toIndexed(meta, resources.extras?.[meta.id], resources.styleWords)
      stager.add(text, i)
      stager.cjk(text, i)
      return text
    })
    const docs = metas.length
    const ids = metas.map((m) => m.id)
    // both files name their build: an open page may fetch the CJK file after a site update
    const build = buildFingerprint(ids, texts)
    const header = {
      docs,
      styles: [...styleWords(metas, resources)],
      ids: idsFingerprint(ids),
      build,
    }
    files.set(category + '.idx', gzipSync(encodeStaged(stager.packWords(), header), { level: 9 }))
    files.set(
      category + '.cjk',
      gzipSync(encodeStaged(stager.packCjk(), { docs, build }), { level: 9 }),
    )
    // the tag filter's translated tags, without the rest of the text (design.md, Prebuilt)
    const tags = Object.entries(resources.extras ?? {}).flatMap(([id, extra]) =>
      extra.t ? [[id, extra.t]] : [],
    )
    files.set(category + '.tags.json', Buffer.from(JSON.stringify(Object.fromEntries(tags))))
  }
  return files
}
