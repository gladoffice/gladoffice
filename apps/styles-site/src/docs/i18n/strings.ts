// SPDX-License-Identifier: Apache-2.0
// The developer docs' strings in a language (docs/spec/docs-site.md, Languages): one
// dictionary a language beside this file, `<lang>.ts` (`zh-TW.ts` is generated from `zh.ts`),
// whose default export `satisfies Record<keyof typeof en, string>`. A language without a
// dictionary is not published (lib/translations.ts), so English never stands in for it.
import { format } from '@gladoffice/i18n'
import en from './en'

export type DocsKey = keyof typeof en
export type DocsStrings = Record<DocsKey, string>
type Module = { default: Partial<DocsStrings> }

/**
 * The dictionary files by path. Vite (the pages, the tests) reads them with its glob; the
 * build's scripts run under Bun, which has no glob, and import the same files themselves.
 */
const files: Record<string, Module> =
  'Bun' in globalThis
    ? await importFiles()
    : import.meta.glob<Module>(['./*.ts', '!./en.ts', '!./strings.ts'], { eager: true })

async function importFiles(): Promise<Record<string, Module>> {
  const { readdirSync } = await import('node:fs')
  const names = readdirSync(new URL('.', import.meta.url)).filter(
    (name) => name.endsWith('.ts') && name !== 'en.ts' && name !== 'strings.ts',
  )
  const modules = await Promise.all(
    names.map(
      (name) => import(/* @vite-ignore */ new URL(name, import.meta.url).href) as Promise<Module>,
    ),
  )
  return Object.fromEntries(names.map((name, i) => [`./${name}`, modules[i]!]))
}

/** the delivered dictionaries by language (`./zh-TW.ts` → `zh-TW`) */
export const DICTIONARIES: Partial<Record<string, Partial<DocsStrings>>> = Object.fromEntries(
  Object.entries(files).map(([path, module]) => [path.slice(2, -3), module.default]),
)

/** the English source */
export const EN_STRINGS: DocsStrings = en

/** a language's strings: its own dictionary over English (only a published one is used) */
export function docsStrings(lang: string): DocsStrings {
  return { ...en, ...DICTIONARIES[lang] }
}

/** a string with its placeholders filled */
export const fill = (text: string, values: Record<string, string | number>, lang = 'en') =>
  format(text, values, lang as never)
