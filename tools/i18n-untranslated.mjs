// SPDX-License-Identifier: Apache-2.0
/**
 * UI dictionaries: finds strings still left in English, writes translation batches,
 * applies finished batches, and checks keys and placeholders (docs/spec/i18n.md,
 * Translation process).
 *
 * A value counts as untranslated in a language when it equals the English value (for a
 * `|context` key also the English words before the `|`), the English text has letters
 * outside its placeholders, and it is not in ALLOW_FILE.
 *
 *   node tools/i18n-untranslated.mjs                  counts per dictionary and language
 *   node tools/i18n-untranslated.mjs --list [lang]    every untranslated value, then every
 *                                                     English Help page with no file in a
 *                                                     language (`(page)` rows)
 *   node tools/i18n-untranslated.mjs --batches <dir>  one <dir>/<lang>.json per language:
 *                                                     each value with its English source,
 *                                                     placeholders and context, the rules
 *                                                     and the glossary
 *   node tools/i18n-untranslated.mjs --apply <file|dir>
 *                                                     writes each entry's `translation`
 *                                                     into its dictionary; a translation
 *                                                     equal to English goes to ALLOW_FILE;
 *                                                     then prettier and tools/zh-tw.mjs
 *   node tools/i18n-untranslated.mjs --check          exit 1 on a missing or extra key, a
 *                                                     placeholder mismatch, a `|context`
 *                                                     left in a translation, or an
 *                                                     untranslated value
 *
 * zh-TW is generated from zh (tools/zh-tw.mjs) and never checked or written here.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Every language a translator writes (en is the source, zh-TW is generated). */
export const TARGETS = [
  'zh',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'pt',
  'it',
  'nl',
  'pl',
  'cs',
  'ru',
  'ar',
  'he',
  'hi',
  'th',
  'vi',
  'id',
  'ms',
]

export const NAMES = {
  zh: 'Simplified Chinese',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  pt: 'Portuguese',
  it: 'Italian',
  nl: 'Dutch',
  pl: 'Polish',
  cs: 'Czech',
  ru: 'Russian',
  ar: 'Arabic',
  he: 'Hebrew',
  hi: 'Hindi',
  th: 'Thai',
  vi: 'Vietnamese',
  id: 'Indonesian',
  ms: 'Malay',
}

/** Dictionary sets: the English source and the folder of `<lang>.ts|json` files. */
/** @type {{ en: string, dir: string, newFile?: { head: string, tail: string }, [field: string]: unknown }[]} */
export const SETS = [
  {
    en: 'apps/web/src/i18n/en.ts',
    moreEn: ['apps/web/src/i18n/en-late.ts'],
    dir: 'apps/web/src/i18n',
  },
  { en: 'apps/web/site/en.ts', dir: 'apps/web/site' },
  { en: 'packages/tts-ui/src/locales/en.ts', dir: 'packages/tts-ui/src/locales' },
  { en: 'packages/artboard/src/i18n/en.ts', dir: 'packages/artboard/src/i18n/locales' },
  // the built-in sounds' names, by id (sound-effects.md, Names)
  {
    en: 'packages/music-library/src/sound/locales/en.ts',
    dir: 'packages/music-library/src/sound/locales',
  },
  // the Publish dialog, loaded with it (publish-site.md)
  {
    en: 'packages/artboard/src/publish/locales/en.ts',
    dir: 'packages/artboard/src/publish/locales',
  },
  {
    en: 'apps/code/src/strings.ts',
    dir: 'apps/code/src/i18n',
    moreEn: ['apps/code/src/shortcut-rows.ts', 'apps/code/src/convert/strings.ts'],
  },
  { en: 'apps/music/src/strings.ts', dir: 'apps/music/src/i18n' },
  {
    en: 'apps/svg/src/i18n/en.ts',
    moreEn: ['apps/svg/src/i18n/en-late.ts'],
    dir: 'apps/svg/src/i18n',
  },
  // the Optimized SVG options panel, loaded with it (svg-editor.md, Optimized SVG)
  { en: 'apps/svg/src/i18n/optimize/en.ts', dir: 'apps/svg/src/i18n/optimize' },
  // the Trace image panel and its messages, loaded with it
  { en: 'apps/svg/src/i18n/trace/en.ts', dir: 'apps/svg/src/i18n/trace' },
  // the city names of the 3D space fly-through's Globe stop (fly-through.md, City stops): proper
  // names, so a language's value may be the English name (Berlin, New York) without a list entry
  {
    en: 'packages/artboard/src/fly-through/space/city-names/en.ts',
    dir: 'packages/artboard/src/fly-through/space/city-names',
    properNames: true,
  },
  // the globe's places (fly-through.md, Places on the globe): proper names too
  {
    en: 'packages/artboard/src/fly-through/space/place-names/en.ts',
    dir: 'packages/artboard/src/fly-through/space/place-names',
    properNames: true,
  },
  { en: 'packages/music-library/src/strings.ts', dir: 'packages/music-library/src/i18n' },
  { en: 'apps/pdf/src/locales/en.ts', dir: 'apps/pdf/src/locales' },
  {
    en: 'apps/pdf/src/app/shortcuts/locales/en.ts',
    dir: 'apps/pdf/src/app/shortcuts/locales',
  },
  { en: 'apps/sheets/src/chrome/strings.ts', dir: 'apps/sheets/src/chrome/i18n' },
  {
    en: 'apps/sheets/src/chrome/shortcuts/locales/en.ts',
    dir: 'apps/sheets/src/chrome/shortcuts/locales',
  },
  { en: 'apps/sheets/src/renderer/i18n/ai/en.ts', dir: 'apps/sheets/src/renderer/i18n/ai' },
  { en: 'apps/sheets/src/renderer/i18n/app/en.ts', dir: 'apps/sheets/src/renderer/i18n/app' },
  {
    en: 'apps/sheets/src/renderer/i18n/dialogs/en.ts',
    dir: 'apps/sheets/src/renderer/i18n/dialogs',
  },
  {
    en: 'packages/image-editor/src/locales/en.ts',
    moreEn: ['packages/image-editor/src/late/on-use.ts'],
    dir: 'packages/image-editor/src/locales',
  },
  {
    en: 'packages/ui/src/command-search/locales/en.ts',
    dir: 'packages/ui/src/command-search/locales',
  },
  {
    en: 'packages/image-editor/src/library/locales/en.ts',
    dir: 'packages/image-editor/src/library/locales',
  },
  { en: 'apps/web/src/settings/locales/en.ts', dir: 'apps/web/src/settings/locales' },
  { en: 'apps/web/src/cloud/locales/en.ts', dir: 'apps/web/src/cloud/locales' },
  { en: 'apps/web/src/open-api/locales/en.ts', dir: 'apps/web/src/open-api/locales' },
  { en: 'apps/web/src/content/locales/en.ts', dir: 'apps/web/src/content/locales' },
  { en: 'packages/ai-web/src/locales/en.ts', dir: 'packages/ai-web/src/locales' },
  // the desktop app's native dialogs (docs/spec/ai-acp.md, Native confirmation)
  { en: 'apps/desktop/native/core/locales/en.json', dir: 'apps/desktop/native/core/locales' },
  {
    en: 'packages/ai-web/src/agent-attachments-strings.ts',
    dir: 'packages/ai-web/src/agent-attachments-locales',
  },
  {
    en: 'packages/ai-web/src/agent-panel-strings.ts',
    dir: 'packages/ai-web/src/agent-panel-locales',
  },
  {
    en: 'packages/ai-web/src/agent-panel-pdf-preset-strings.ts',
    dir: 'packages/ai-web/src/agent-panel-pdf-preset-locales',
  },
  {
    en: 'packages/ai-web/src/agent-panel-queue-strings.ts',
    dir: 'packages/ai-web/src/agent-panel-queue-locales',
  },
  {
    en: 'packages/ai-web/src/agent-panel-sheets-preset-strings.ts',
    dir: 'packages/ai-web/src/agent-panel-sheets-preset-locales',
  },
  { en: 'packages/docs-core/src/i18n/ai/en.ts', dir: 'packages/docs-core/src/i18n/ai' },
  { en: 'packages/docs-core/src/i18n/app/en.ts', dir: 'packages/docs-core/src/i18n/app' },
  { en: 'packages/docs-core/src/i18n/ribbon/en.ts', dir: 'packages/docs-core/src/i18n/ribbon' },
  { en: 'packages/ebook/src/locales/en.ts', dir: 'packages/ebook/src/locales' },
  { en: 'packages/viewer-archive/src/locales/en.ts', dir: 'packages/viewer-archive/src/locales' },
  { en: 'packages/viewer-font/src/locales/en.ts', dir: 'packages/viewer-font/src/locales' },
  { en: 'packages/viewer-hex/src/locales/en.ts', dir: 'packages/viewer-hex/src/locales' },
  { en: 'packages/viewer-email/src/locales/en.ts', dir: 'packages/viewer-email/src/locales' },
  { en: 'packages/viewer-calendar/src/locales/en.ts', dir: 'packages/viewer-calendar/src/locales' },
  { en: 'packages/viewer-notebook/src/locales/en.ts', dir: 'packages/viewer-notebook/src/locales' },
  { en: 'packages/viewer-video/src/locales/en.ts', dir: 'packages/viewer-video/src/locales' },
  { en: 'packages/viewer-model/src/locales/en.ts', dir: 'packages/viewer-model/src/locales' },
  {
    en: 'packages/image-editor/src/late/locales/en.ts',
    dir: 'packages/image-editor/src/late/locales',
  },
  { en: 'apps/music/src/late/locales/en.ts', dir: 'apps/music/src/late/locales' },
  // the Help site's own words (docs/spec/help-site.md, Languages)
  { en: 'apps/styles-site/src/help/i18n/en.ts', dir: 'apps/styles-site/src/help/i18n' },
  // the developer docs' own words (docs/spec/docs-site.md, Languages): no language has a file
  // until its translation is delivered (`--apply` starts each from English)
  {
    en: 'apps/styles-site/src/docs/i18n/en.ts',
    dir: 'apps/styles-site/src/docs/i18n',
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type en from './en'\n\nexport default ",
      tail: ' satisfies Record<keyof typeof en, string>\n',
    },
  },
  // Batch convert's recipe part, loaded with it (conversions.md, 10.9)
  {
    en: 'apps/web/src/convert/recipe-locales/en.ts',
    dir: 'apps/web/src/convert/recipe-locales',
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type { en } from './en'\n\nexport default ",
      tail: ' satisfies Record<keyof typeof en, string>\n',
    },
  },
  { en: 'packages/ai-web/src/picture-locales/en.ts', dir: 'packages/ai-web/src/picture-locales' },
  {
    en: 'packages/ai-web/src/translate-document-strings.ts',
    dir: 'packages/ai-web/src/translate-document-locales',
  },
  // Beta viewers: no language has a file yet (`--apply` starts each from English)
  // and Document properties › Info's shared words (document-info.md, Editors) and the Check
  // Accessibility panel's (document-accessibility.md)
  ...[
    'viewer-paged/src',
    'viewer-cad/src',
    'ui/src/doc-info-strings',
    'ui/src/accessibility-strings',
  ].map((name) => ({
    en: `packages/${name}/locales/en.ts`,
    dir: `packages/${name}/locales`,
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type { en } from './en'\n\nexport default ",
      tail: ' satisfies Record<keyof typeof en, string>\n',
    },
  })),
  // signing in to publish, for the Publish dialog and the content manager (publish-sign-in.md)
  {
    en: 'packages/ui/src/sign-in-strings/locales/en.ts',
    dir: 'packages/ui/src/sign-in-strings/locales',
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type { en } from './en'\n\nexport default ",
      tail: ' satisfies Record<keyof typeof en, string>\n',
    },
  },
  // why a file does not open (docs-encrypted-files.md)
  {
    en: 'packages/ui/src/open-errors/en.ts',
    dir: 'packages/ui/src/open-errors',
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type { en } from './en'\n\nexport default ",
      tail: ' satisfies Record<keyof typeof en, string>\n',
    },
  },
  // no sound output, for Music, its library and the Audio editor (music/editor.md, Transport)
  {
    en: 'packages/ui/src/sound-output/en.ts',
    dir: 'packages/ui/src/sound-output',
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type { en } from './en'\n\nexport default ",
      tail: ' satisfies Record<keyof typeof en, string>\n',
    },
  },
  { en: 'apps/audio/src/locales/en.ts', dir: 'apps/audio/src/locales' },
  {
    en: 'apps/audio/src/sound-library/locales/en.ts',
    dir: 'apps/audio/src/sound-library/locales',
  },
  {
    en: 'apps/subtitles/src/locales/en.ts',
    dir: 'apps/subtitles/src/locales',
    // no language has a file yet: `--apply` starts each from English (see `NEW_FILE`)
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type { Strings } from '../i18n'\n\nexport default ",
      tail: ' satisfies Strings\n',
    },
  },
  {
    en: 'apps/scene3d/src/locales/en.ts',
    dir: 'apps/scene3d/src/locales',
    // no language has a file yet: `--apply` starts each from English (see `NEW_FILE`)
    newFile: {
      head: "// SPDX-License-Identifier: Apache-2.0\nimport type { Strings } from '../i18n'\n\nexport default ",
      tail: ' satisfies Strings\n',
    },
  },
]

/**
 * A set with `newFile` may lack a language's file: every value counts as untranslated
 * there, and `--apply` writes the file (head, every English value, tail) before the
 * translations go in.
 */
export function newFileText(set, english) {
  const body = [...english]
    .map(([key, { value }]) => `  ${/^\w+$/.test(key) ? key : quote(key)}: ${quote(value)},`)
    .join('\n')
  return `${set.newFile.head}{\n${body}\n}${set.newFile.tail}`
}

/**
 * Values that are correctly the same as English (a brand, a unit, a word the language
 * borrows): `"<dictionary folder>|<key>"`, or `"*|<English value>"` for any dictionary,
 * maps to `"*"` (every language) or to the languages where the English text is right.
 * Translators decide what goes in it: `--apply` adds a translation equal to English.
 */
export const ALLOW_FILE = 'tools/i18n-same-as-english.json'
const readAllow = () => JSON.parse(readFileSync(join(ROOT, ALLOW_FILE), 'utf8'))

export const RULES = [
  'Each entry is a UI string whose value in this language is still the English text.',
  "Set `translation` to the text for this language. If the English text is already the right one in this language (a brand or product name, a file format, a unit, or a word the language's usual office software keeps in English), set `translation` to exactly the English text; it is then recorded as correct.",
  'Keep every placeholder exactly: `{name}` (and `{{name}}` in PDF strings), same names, no translation inside the braces. You may move them.',
  "Strings are UI labels: keep them short and use the platform's usual software vocabulary. Never translate GladOffice, product names or file extensions.",
  'A key with `|` (`Bold|icon weight`) gives the meaning after the `|`; translate the word in that sense and never write the `|` or the context.',
  "Keyboard key names follow the language's localized Microsoft Office convention.",
  'Chinese and Japanese: no space between CJK characters and Latin letters, digits or placeholders. Simplified Chinese quotes with “ ” and ‘ ’; Japanese uses 「」.',
  'French: a non-breaking space (U+00A0) before : ; ! ? and inside « ».',
  'Traditional Chinese (zh-TW) is generated from Simplified Chinese; never write it.',
  'Use `section`, `neighbours` (the English strings around it) and `usedIn` (where the code uses it) for context; read the code when the meaning is unclear.',
  'When done, run: node tools/i18n-untranslated.mjs --apply <this file>',
]

/** The glossary table of docs/spec/i18n.md, as [English, notes] rows. */
export function glossary() {
  const text = readFileSync(join(ROOT, 'docs/spec/i18n.md'), 'utf8')
  const part = text.slice(
    text.indexOf('## Glossary'),
    text.indexOf('\n## ', text.indexOf('## Glossary') + 3),
  )
  return part
    .split('\n')
    .filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l))
    .slice(1)
    .map((l) =>
      l
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim()),
    )
}

/** An ICU plural argument (`{n, plural, one {week} other {# weeks}}`, @gladoffice/i18n). */
const PLURAL = /\{(\w+), plural,(?:[^{}]|\{[^{}]*\})*\}/g

/** `{name}` and i18next `{{name}}` placeholders, sorted; a plural counts as its argument. */
export function placeholders(text) {
  return [...text.replace(PLURAL, '{$1}').matchAll(/\{\{?\s*([\w.]+)\s*\}?\}/g)]
    .map((m) => m[1])
    .sort()
}

/** True when the text has letters outside its placeholders. */
function hasWords(text) {
  return /\p{L}/u.test(text.replace(/\{\{?\s*[\w.]+\s*\}?\}/g, ''))
}

/** The English text a reader sees: a `|context` key shows the words before the `|`. */
function shownEnglish(key, en) {
  return key.includes('|') && en.includes('|') ? en.slice(0, en.indexOf('|')) : en
}

/** True when a value is still English: the English value, or a `|context` key's shown words. */
export function leftInEnglish(key, en, value) {
  const shown = shownEnglish(key, en)
  return (value === en || value === shown) && hasWords(shown)
}

function stringValue(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isParenthesizedExpression(node)) return stringValue(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = stringValue(node.left)
    const b = stringValue(node.right)
    return a === undefined || b === undefined ? undefined : a + b
  }
  return undefined
}

function unwrap(node) {
  while (
    node &&
    (ts.isSatisfiesExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isParenthesizedExpression(node))
  ) {
    node = node.expression
  }
  return node
}

/**
 * The first exported (or default-exported) object literal of a .ts file, flattened:
 * key → { value, node, section } (section: the last comment above the key).
 */
function parseTs(path) {
  const text = readFileSync(path, 'utf8')
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  let object
  for (const statement of source.statements) {
    if (object) break
    if (ts.isExportAssignment(statement)) object = unwrap(statement.expression)
    else if (
      ts.isVariableStatement(statement) &&
      statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      const init = unwrap(statement.declarationList.declarations[0]?.initializer)
      if (init && ts.isObjectLiteralExpression(init)) object = init
    }
  }
  if (!object || !ts.isObjectLiteralExpression(object))
    throw new Error(`${path}: no exported object`)
  const out = new Map()
  let section = ''
  const walk = (obj, prefix) => {
    for (const prop of obj.properties) {
      if (!ts.isPropertyAssignment(prop)) throw new Error(`${path}: unsupported ${prop.getText()}`)
      for (const c of ts.getLeadingCommentRanges(text, prop.getFullStart()) ?? [])
        section = text
          .slice(c.pos, c.end)
          .replace(/^\/\/\s*(──\s*)?|^\/\*+|\*+\/$/g, '')
          .trim()
      const name =
        ts.isIdentifier(prop.name) ||
        ts.isStringLiteral(prop.name) ||
        ts.isNumericLiteral(prop.name)
          ? prop.name.text
          : prop.name.getText()
      const init = unwrap(prop.initializer)
      if (ts.isObjectLiteralExpression(init)) walk(init, `${prefix}${name}.`)
      else {
        const value = stringValue(init)
        if (value === undefined) throw new Error(`${path}: ${name} is not a string literal`)
        out.set(prefix + name, { value, node: prop.initializer, section })
      }
    }
  }
  walk(object, '')
  return out
}

function parseJson(path) {
  const out = new Map()
  const walk = (obj, prefix) => {
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object') walk(v, `${prefix}${k}.`)
      else out.set(prefix + k, { value: String(v), section: prefix.slice(0, -1) })
    }
  }
  walk(JSON.parse(readFileSync(path, 'utf8')), '')
  return out
}

const parse = (path) => (path.endsWith('.json') ? parseJson(path) : parseTs(path))

/** A set's English: its file, then `moreEn`, keys whose English loads elsewhere (Code's shortcut rows). */
const englishOf = (set) => {
  const out = parse(join(ROOT, set.en))
  for (const file of set.moreEn ?? [])
    for (const [key, entry] of parse(join(ROOT, file))) out.set(key, entry)
  return out
}

function allowed(allow, dir, key, english, lang) {
  for (const id of [`${dir}|${key}`, `*|${english}`]) {
    const rule = allow[id]
    if (rule === '*' || (Array.isArray(rule) && rule.includes(lang))) return true
  }
  return false
}

const fileOf = (set, lang) => `${set.dir}/${lang}.${set.en.endsWith('.json') ? 'json' : 'ts'}`

/** Untranslated values and structural problems (missing or extra keys, placeholders, `|`). */
export function scan(exists = (file) => existsSync(join(ROOT, file))) {
  const allow = readAllow()
  const untranslated = []
  const problems = []
  for (const set of SETS) {
    const english = englishOf(set)
    for (const lang of TARGETS) {
      const file = fileOf(set, lang)
      if (!exists(file)) {
        if (!set.newFile) problems.push(`${file}: the file is missing`)
        else
          for (const [key, { value: en }] of english)
            if (hasWords(en) && !allowed(allow, set.dir, key, en, lang))
              untranslated.push({ set, file, lang, key, en })
        continue
      }
      const dict = parse(join(ROOT, file))
      for (const key of dict.keys())
        if (!english.has(key)) problems.push(`${file}: extra key ${JSON.stringify(key)}`)
      for (const [key, { value: en }] of english) {
        const value = dict.get(key)?.value
        if (value === undefined) {
          problems.push(`${file}: missing key ${JSON.stringify(key)}`)
          continue
        }
        if (placeholders(en).join() !== placeholders(value).join())
          problems.push(`${file}: placeholders of ${JSON.stringify(key)}: ${JSON.stringify(value)}`)
        if (key.includes('|') && value !== en && value.includes('|'))
          problems.push(
            `${file}: ${JSON.stringify(key)} keeps its |context: ${JSON.stringify(value)}`,
          )
        if (
          leftInEnglish(key, en, value) &&
          !set.properNames &&
          !allowed(allow, set.dir, key, en, lang)
        )
          untranslated.push({ set, file, lang, key, en })
      }
    }
  }
  return { untranslated, problems }
}

/**
 * Every dictionary set, parsed: `{ dir, english, langs }` with `english` key → value and
 * `langs` language → (key → value), zh-TW included; and `allowed(dir, key, english, lang)`,
 * true when ALLOW_FILE says the English text is right there (tools/i18n-matrix.mjs).
 */
export function dictionaries() {
  const allow = readAllow()
  const sets = SETS.map((set) => {
    const values = (path) => new Map([...parse(path)].map(([key, { value }]) => [key, value]))
    const langs = new Map()
    for (const lang of [...TARGETS, 'zh-TW']) {
      const file = join(ROOT, fileOf(set, lang))
      if (existsSync(file)) langs.set(lang, values(file))
    }
    const english = new Map([...englishOf(set)].map(([key, { value }]) => [key, value]))
    return { dir: set.dir, english, langs }
  })
  return {
    sets,
    allowed: (dir, key, english, lang) =>
      allowed(allow, dir, key, english, lang === 'zh-TW' ? 'zh' : lang),
  }
}

let sources
/** Up to three places outside the dictionaries and tests that use a key. */
function usedIn(key) {
  sources ??= execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--',
      ...['apps', 'packages'].flatMap((d) => ['ts', 'tsx', 'svelte'].map((x) => `${d}/**/*.${x}`)),
      ':!*i18n/**',
      ':!*locales/**',
      ':!*strings.ts',
      ':!*.test.*',
      ':!*/tests/**',
    ],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 },
  )
    .split('\0')
    .filter(Boolean)
    .map((file) => [file, readFileSync(join(ROOT, file), 'utf8')])
  // the key as a string literal; an identifier key also as a property (`s.appOk`)
  const quoted = [`'${key}'`, `"${key}"`, `\`${key}\``]
  const property = /^\w+$/.test(key) ? new RegExp(`\\.${key}\\b`) : undefined
  const found = []
  for (const [file, text] of sources) {
    let at = -1
    for (const needle of quoted) if ((at = text.indexOf(needle)) >= 0) break
    if (at < 0 && property) at = text.search(property)
    if (at < 0) continue
    const start = text.lastIndexOf('\n', at) + 1
    const end = text.indexOf('\n', at)
    const line = text.slice(0, at).split('\n').length
    found.push(
      `${file}:${line}  ${text
        .slice(start, end < 0 ? undefined : end)
        .trim()
        .slice(0, 160)}`,
    )
    if (found.length === 3) break
  }
  return found
}

function writeBatches(dir) {
  const { untranslated } = scan()
  const englishBySet = new Map()
  const context = new Map()
  /** @type {Map<string, Record<string, unknown>[]>} */
  const rows = new Map(TARGETS.map((l) => [l, []]))
  for (const u of untranslated) {
    if (!englishBySet.has(u.set.en)) englishBySet.set(u.set.en, englishOf(u.set))
    const english = englishBySet.get(u.set.en)
    const id = `${u.set.dir}|${u.key}`
    if (!context.has(id)) {
      const keys = [...english.keys()]
      const at = keys.indexOf(u.key)
      context.set(id, {
        section: english.get(u.key).section || undefined,
        neighbours: [...keys.slice(Math.max(0, at - 3), at), ...keys.slice(at + 1, at + 4)].map(
          (k) => english.get(k).value,
        ),
        usedIn: usedIn(u.key),
      })
    }
    ;/** @type {Record<string, unknown>[]} */ (rows.get(u.lang)).push({
      id,
      file: u.file,
      key: u.key,
      en: u.en,
      placeholders: placeholders(u.en),
      ...context.get(id),
      translation: null,
    })
  }
  const rules = RULES
  const terms = glossary().map(([english, notes]) => ({ english, notes }))
  const counts = {}
  for (const [lang, entries] of rows) {
    counts[lang] = entries.length
    if (!entries.length) continue
    const batch = { lang, language: NAMES[lang], rules, glossary: terms, entries }
    writeFileSync(join(dir, `${lang}.json`), `${JSON.stringify(batch, null, 2)}\n`)
  }
  return counts
}

const quote = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`

function apply(paths) {
  const allow = readAllow()
  const edits = new Map() // file → Map(key → text)
  const errors = []
  let kept = 0
  for (const path of paths) {
    const batch = JSON.parse(readFileSync(path, 'utf8'))
    for (const e of batch.entries) {
      const t = e.translation
      if (t == null || t === '') continue
      if (placeholders(t).join() !== placeholders(e.en).join()) {
        errors.push(`${batch.lang} ${e.id}: placeholders differ: ${JSON.stringify(t)}`)
        continue
      }
      if (e.key.includes('|') && t !== e.en && t.includes('|')) {
        errors.push(`${batch.lang} ${e.id}: keeps its |context: ${JSON.stringify(t)}`)
        continue
      }
      if (t === e.en || t === shownEnglish(e.key, e.en)) {
        const rule = allow[e.id]
        if (rule !== '*') {
          const langs = new Set([...(rule ?? []), batch.lang])
          allow[e.id] = TARGETS.every((l) => langs.has(l))
            ? '*'
            : TARGETS.filter((l) => langs.has(l))
        }
        kept++
        continue
      }
      if (!edits.has(e.file)) edits.set(e.file, new Map())
      edits.get(e.file).set(e.key, t)
      // a language's first translations of a set with `newFile`: start the file from English
      const set = SETS.find((one) => e.file === fileOf(one, batch.lang))
      if (set?.newFile && !existsSync(join(ROOT, e.file)))
        writeFileSync(join(ROOT, e.file), newFileText(set, englishOf(set)))
    }
  }
  for (const [file, changes] of edits) {
    const full = join(ROOT, file)
    if (file.endsWith('.json')) {
      const data = JSON.parse(readFileSync(full, 'utf8'))
      for (const [key, t] of changes) {
        const parts = key.split('.')
        let obj = data
        for (const p of parts.slice(0, -1)) obj = obj[p]
        obj[parts.at(-1)] = t
      }
      writeFileSync(full, `${JSON.stringify(data, null, 2)}\n`)
    } else {
      let text = readFileSync(full, 'utf8')
      const nodes = parseTs(full)
      const spans = [...changes].map(([key, t]) => {
        const node = nodes.get(key)?.node
        if (!node) throw new Error(`${file}: no key ${JSON.stringify(key)}`)
        return [node.getStart(), node.getEnd(), quote(t)]
      })
      for (const [start, end, q] of spans.sort((a, b) => b[0] - a[0]))
        text = text.slice(0, start) + q + text.slice(end)
      writeFileSync(full, text)
    }
  }
  const sorted = Object.fromEntries(Object.entries(allow).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(join(ROOT, ALLOW_FILE), `${JSON.stringify(sorted, null, 2)}\n`)
  const files = [...edits.keys(), ALLOW_FILE]
  execFileSync('bunx', ['prettier', '--write', '--log-level', 'warn', ...files], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  if ([...edits.keys()].some((f) => /\/zh\.(ts|json)$/.test(f)))
    execFileSync('node', ['tools/zh-tw.mjs'], { cwd: ROOT, stdio: 'inherit' })
  console.log(
    `translated ${[...edits.values()].reduce((n, m) => n + m.size, 0)}, kept ${kept} as English`,
  )
  for (const e of errors) console.error(e)
  if (errors.length) process.exitCode = 1
}

/** the Help site's content (docs/spec/help-site.md, Content files, Guide pages) */
const HELP_CONTENT = 'apps/styles-site/src/help/content'

/**
 * Every English Help page with no file in a language a translator writes (help-site.md, Guide
 * pages): `{ lang, file, en }`, the missing file and its English source. The index pages
 * (`pages.json`) are left out: every language has its file. Listed by `--list`, never refused
 * by `--check`: such a page is a fallback page until its translation is delivered.
 */
export function untranslatedHelpPages(root = ROOT) {
  const en = join(root, HELP_CONTENT, 'en')
  const pages = readdirSync(en, { recursive: true })
    // repository paths with forward slashes, as everywhere in the listing, on Windows too
    .map((p) => String(p).split(sep).join('/'))
    .filter((p) => p.endsWith('.json') && p !== 'pages.json')
    .sort()
  return TARGETS.flatMap((lang) =>
    pages
      .filter((p) => !existsSync(join(root, HELP_CONTENT, lang, p)))
      .map((p) => ({ lang, file: `${HELP_CONTENT}/${lang}/${p}`, en: `${HELP_CONTENT}/en/${p}` })),
  )
}

function main(argv) {
  const arg = (flag) => argv[argv.indexOf(flag) + 1]
  if (argv.includes('--apply')) {
    const target = arg('--apply')
    const paths = statSync(target).isDirectory()
      ? readdirSync(target)
          .filter((f) => f.endsWith('.json'))
          .map((f) => join(target, f))
      : [target]
    return apply(paths)
  }
  if (argv.includes('--batches')) {
    const counts = writeBatches(arg('--batches'))
    console.log(
      Object.entries(counts)
        .map(([l, n]) => `${l} ${n}`)
        .join(', '),
    )
    return
  }
  const { untranslated, problems } = scan()
  if (argv.includes('--list')) {
    const lang = arg('--list')
    for (const u of untranslated)
      if (!lang || lang.startsWith('-') || u.lang === lang)
        console.log(`${u.file}\t${u.key}\t${u.en}`)
    // whole Help pages a language has no file for: the key is the page, the source its file
    for (const p of untranslatedHelpPages())
      if (!lang || lang.startsWith('-') || p.lang === lang)
        console.log(`${p.file}\t(page)\t${p.en}`)
  } else {
    const byDir = new Map()
    for (const u of untranslated) {
      const row = byDir.get(u.set.dir) ?? new Map()
      row.set(u.lang, (row.get(u.lang) ?? 0) + 1)
      byDir.set(u.set.dir, row)
    }
    for (const [dir, row] of byDir)
      console.log(`${dir}: ${[...row].map(([l, n]) => `${l} ${n}`).join(', ')}`)
    const byLang = new Map(TARGETS.map((l) => [l, 0]))
    for (const u of untranslated) byLang.set(u.lang, /** @type {number} */ (byLang.get(u.lang)) + 1)
    console.log(`untranslated: ${[...byLang].map(([l, n]) => `${l} ${n}`).join(', ')}`)
    const pages = new Map(TARGETS.map((l) => [l, 0]))
    for (const p of untranslatedHelpPages())
      pages.set(p.lang, /** @type {number} */ (pages.get(p.lang)) + 1)
    console.log(
      `Help pages without a translation: ${[...pages].map(([l, n]) => `${l} ${n}`).join(', ')}`,
    )
  }
  for (const p of problems) console.error(p)
  if (argv.includes('--check') && (untranslated.length || problems.length)) process.exit(1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
