// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's strings in a language: its own dictionary where there is one, English
// for every key it lacks (docs/spec/knowledge-site.md, Languages). No language but English has
// a dictionary yet: translation is a later step; a translated `<lang>.ts` (`satisfies
// Partial<Record<KnowledgeKey, string>>`) is added to DICTIONARIES.
import { format } from '../../../../../packages/i18n/src/index'
import en from './en'

export type KnowledgeKey = keyof typeof en
type KnowledgeStrings = Record<KnowledgeKey, string>

/** the translated dictionaries by language */
const DICTIONARIES: Partial<Record<string, Partial<KnowledgeStrings>>> = {}

export function knowledgeStrings(lang: string): KnowledgeStrings {
  return { ...en, ...DICTIONARIES[lang] }
}

/** a string with its placeholders filled: `{app}`, `{format}`, `{count}`… */
export const fill = (text: string, values: Record<string, string | number>, lang = 'en') =>
  format(text, values, lang as never)
