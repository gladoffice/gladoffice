// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's strings in a language (docs/spec/knowledge-site.md, Languages): one
// dictionary a language beside this file, `<lang>.ts` (`zh-TW.ts` is generated from `zh.ts`),
// whose default export `satisfies Record<keyof typeof en, string>`; English for a key or a
// language that is missing (the test `every language has the Knowledge interface strings…`
// fails then).
import { format } from '@gladoffice/i18n'
import en from './en'

export type KnowledgeKey = keyof typeof en
type KnowledgeStrings = Record<KnowledgeKey, string>
type Module = { default: Partial<KnowledgeStrings> }

/**
 * The dictionary files by path. Vite (the pages, the tests) reads them with its glob; the build's
 * data script runs under Bun, which has no glob, and imports the same files itself.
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

/** the translated dictionaries by language (`./zh-TW.ts` → `zh-TW`) */
export const DICTIONARIES: Partial<Record<string, Partial<KnowledgeStrings>>> = Object.fromEntries(
  Object.entries(files).map(([path, module]) => [path.slice(2, -3), module.default]),
)

export function knowledgeStrings(lang: string): KnowledgeStrings {
  return { ...en, ...DICTIONARIES[lang] }
}

/** a string with its placeholders filled: `{app}`, `{format}`, `{count}`… */
export const fill = (text: string, values: Record<string, string | number>, lang = 'en') =>
  format(text, values, lang as never)
