// SPDX-License-Identifier: Apache-2.0
// The developer docs' untranslated text (docs/spec/docs-site.md, Languages): the one list a
// translation package is built from. For each language (all but English and zh-TW, which is
// generated from zh), the UI strings its dictionary lacks and every prose unit of every page
// it has not translated, each with its page, id and English text. Identifiers (commands,
// options, op names, parameters, JSON keys, code) are never units. Reads .cache/docs.json:
// run scripts/build-docs.mjs (or docs-data.ts) first.
//   bun apps/styles-site/scripts/docs-untranslated.ts [<lang>…] [--out <dir>]
// prints a count per language; with --out, writes <dir>/<lang>.json for each language.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DICTIONARIES, EN_STRINGS } from '../src/docs/i18n/strings'
import type { DocsData } from '../src/docs/lib/data'
import { docsPages } from '../src/docs/lib/model'
import { untranslated, type Translations } from '../src/docs/lib/translations'
import { CACHE, SITE_ROOT } from '../src/lib/paths.mjs'
import { SITE_LANGS } from '../src/lib/types'

const args = process.argv.slice(2)
const outAt = args.indexOf('--out')
const out = outAt >= 0 ? args[outAt + 1] : undefined
const named = args.filter((a, i) => !a.startsWith('--') && i !== outAt + 1)
const langs = named.length ? named : SITE_LANGS.filter((l) => l !== 'en' && l !== 'zh-TW')

const data = JSON.parse(readFileSync(join(CACHE, 'docs.json'), 'utf8')) as DocsData
const pages = docsPages(data)
const translations: Translations = {}
const contentDir = join(SITE_ROOT, 'src', 'docs', 'content')
if (existsSync(contentDir))
  for (const lang of readdirSync(contentDir))
    for (const file of readdirSync(join(contentDir, lang)).filter((f) => f.endsWith('.json')))
      (translations[lang] ??= {})[file.slice(0, -5)] = JSON.parse(
        readFileSync(join(contentDir, lang, file), 'utf8'),
      ) as Record<string, string>

if (out) mkdirSync(out, { recursive: true })
for (const lang of langs) {
  const missing = untranslated(pages, lang, translations, DICTIONARIES[lang])
  console.log(`${lang}: ${missing.ui.length} UI strings, ${missing.units.length} units`)
  if (out)
    writeFileSync(
      join(out, `${lang}.json`),
      `${JSON.stringify(
        {
          lang,
          // where the delivery goes: the dictionary, and one file per page of units by id
          dictionary: `apps/styles-site/src/docs/i18n/${lang}.ts`,
          content: `apps/styles-site/src/docs/content/${lang}/<page>.json`,
          ui: Object.fromEntries(
            missing.ui.map((key) => [key, EN_STRINGS[key as keyof typeof EN_STRINGS]]),
          ),
          units: missing.units,
        },
        null,
        2,
      )}\n`,
    )
}
