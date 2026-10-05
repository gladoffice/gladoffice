#!/usr/bin/env node
/** Regenerates src/index.json (template metadata catalog) from templates/*.json */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { detectLanguage, imageCount, photoCount, templateText } from './detect-lang.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')

const metas = []
for (const fname of readdirSync(templatesDir)
  .filter((f) => f.endsWith('.json'))
  .sort()) {
  const t = JSON.parse(readFileSync(join(templatesDir, fname), 'utf8'))
  metas.push({
    id: t.id,
    name: t.name,
    category: t.category,
    tags: t.tags,
    width: t.width,
    height: t.height,
    palette: t.palette,
    description: t.description,
    author: t.author,
    i18n: t.i18n,
    // derived: the language the design is written in, and what the user must supply
    lang: detectLanguage(templateText(t)),
    pageCount: t.pages.length,
    photos: photoCount(t),
    images: imageCount(t),
  })
}

writeFileSync(join(here, '..', 'src', 'index.json'), JSON.stringify(metas, null, 1))
console.log(`✓ indexed ${metas.length} templates`)
