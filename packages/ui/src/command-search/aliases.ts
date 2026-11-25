// SPDX-License-Identifier: Apache-2.0
// The editors' aliases (docs/spec/command-search.md, Search quality): one file per editor and
// language, `aliases/<editor>/<lang>.ts`, keyed by command id. Only the open editor's English
// file and its interface language's file load, when the search opens.
import { uiLang } from '@gladoffice/i18n/lazy-strings'
import type { AliasTable } from './build'

const files = import.meta.glob<{ default: AliasTable }>('./aliases/*/*.ts')

/**
 * The editor's English aliases and those of `lang`, and the "Save as <type>" entries' English
 * ones (`formats`, every editor's); a missing or failed file is left out.
 */
export async function aliasesFor(editor: string, lang: string): Promise<AliasTable[]> {
  const langs = [...new Set(['en', uiLang(lang)])]
  const tables = await Promise.all(
    [...langs.map((code) => `${editor}/${code}`), 'formats/en'].map((path) =>
      files[`./aliases/${path}.ts`]?.().then(
        (file) => file.default,
        () => undefined,
      ),
    ),
  )
  return tables.filter((table): table is AliasTable => !!table)
}
