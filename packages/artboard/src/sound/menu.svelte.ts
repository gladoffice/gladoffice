// SPDX-License-Identifier: Apache-2.0
/**
 * What a short sound menu lists (docs/spec/sound-effects.md, Menus): the common sounds and the
 * ones the document uses, by name in the UI language. The sounds' list and names load as the
 * menu mounts.
 */
import { COMMON_SFX, isSfxId, type SfxId } from '@gladoffice/music-core/sfx-ids'
import { locale } from '../i18n/locale.svelte'
import { soundLabelsIn } from './label-names'

export function soundMenu(used: () => Iterable<unknown>) {
  let list = $state.raw<typeof import('@gladoffice/music-core/sfx-list')>()
  let names = $state.raw<Partial<Record<SfxId, string>>>({})
  $effect(() => {
    const lang = locale.current
    let live = true
    void Promise.all([import('@gladoffice/music-core/sfx-list'), soundLabelsIn(lang)]).then(
      ([sounds, labels]) => {
        if (live) [list, names] = [sounds, labels]
      },
      // offline: the menu keeps the ids
      () => undefined,
    )
    return () => (live = false)
  })
  const sounds = $derived(
    [...new Set([...COMMON_SFX, ...[...used()].filter(isSfxId)])]
      .map((id) => ({ id, label: names[id] ?? id }))
      .sort((a, b) => a.label.localeCompare(b.label, locale.current)),
  )
  return {
    get sounds() {
      return sounds
    },
    /** a sound's entry in the list, once it has loaded */
    info: (id: SfxId) => list?.sfxInfo(id),
  }
}
