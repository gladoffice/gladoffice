<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // A track's tablature: its tuning and capo (docs/spec/music/editor.md, Tablature).
  import {
    MAX_CAPO,
    TAB_TUNINGS,
    TAB_TUNING_NAMES,
    stringName,
    tuningOf,
    type Track,
  } from '@gladoffice/music-core'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import { translate, type MusicStrings } from './strings'

  let {
    track,
    strings,
    apply,
  }: { track: Track; strings: MusicStrings; apply: (ops: unknown[]) => boolean } = $props()

  const uid = $props.id()
  const t = (key: Parameters<typeof translate>[1]) => translate(strings, key)
  const tuning = $derived(track.tab && (tuningOf(track.tab.strings) ?? 'own'))
  const set = (on: string | readonly number[] | null, capo: number) =>
    apply([{ op: 'setTrackTab', track: track.id, strings: on, ...(on && capo ? { capo } : {}) }])
</script>

<div class="music-field">
  <span id="{uid}-tab">{t('tablature')}</span>
  <LazySelect
    labelledby="{uid}-tab"
    value={tuning ?? ''}
    data-command="music.tablature"
    options={[
      { value: '', label: t('markNone') },
      ...TAB_TUNING_NAMES.map((name) => ({ value: name as string, label: t(`tab_${name}`) })),
      // a tuning from a file, by its strings from the lowest
      ...(tuning === 'own'
        ? [{ value: 'own', label: [...track.tab!.strings].reverse().map(stringName).join(' ') }]
        : []),
    ]}
    onchange={(event) => {
      const value = event.currentTarget.value
      if (value !== 'own')
        set(value ? TAB_TUNINGS[value as keyof typeof TAB_TUNINGS] : null, track.tab?.capo ?? 0)
    }}
  />
</div>
{#if track.tab}
  <label class="music-field">
    <span>{t('capo')}</span>
    <input
      type="number"
      min="0"
      max={MAX_CAPO}
      value={track.tab.capo ?? 0}
      data-command="music.capo"
      onchange={(event) => {
        const input = event.currentTarget
        const fits = input.value !== '' && input.validity.valid
        if (!fits || !set(track.tab!.strings, Number(input.value)))
          input.value = String(track.tab!.capo ?? 0)
      }}
    />
  </label>
{/if}
