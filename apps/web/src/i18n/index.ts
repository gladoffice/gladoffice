// SPDX-License-Identifier: Apache-2.0
import { format, type Lang, type Params } from '@gladoffice/i18n'
import { en, type ShellKey, type ShellStrings } from './en'

// One lazy chunk per language; the English strings are already in the bundle.
const shards = import.meta.glob<{ default: ShellStrings }>(['./*.ts', '!./index.ts', '!./en.ts'])

let strings: ShellStrings = en

/** Load the shell strings for a language and answer the language now shown. */
export async function loadShellStrings(lang: Lang): Promise<Lang> {
  const load = shards[`./${lang}.ts`]
  if (!load) return 'en'
  try {
    strings = (await load()).default
    return lang
  } catch {
    // Offline before this language was ever fetched: keep English.
    return 'en'
  }
}

export function t(key: ShellKey, params?: Params): string {
  return format(strings[key] ?? en[key], params)
}

export type { ShellKey, ShellStrings }
