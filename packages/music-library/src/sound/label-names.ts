// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in sounds' names in a UI language (docs/spec/sound-effects.md, Names): English from
 * the sounds' list, another language's from its own file, each loaded on use.
 */
import { uiLang } from '@gladoffice/i18n/lazy-strings'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'

const dictionaries = import.meta.glob<{ default: Partial<Record<SfxId, string>> }>([
  './locales/*.ts',
  '!./locales/en.ts',
])

export async function soundLabelsIn(lang: string): Promise<Record<SfxId, string>> {
  const [{ SFX }, own] = await Promise.all([
    import('@gladoffice/music-core/sfx-list'),
    // offline or a stale chunk after a deploy: English
    dictionaries[`./locales/${uiLang(lang)}.ts`]?.().catch(() => undefined),
  ])
  return Object.fromEntries(SFX.map((s) => [s.id, own?.default[s.id] ?? s.label])) as Record<
    SfxId,
    string
  >
}
