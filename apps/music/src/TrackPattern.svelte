<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- An accompaniment track's speed and lowest note, for the whole song or the section chosen
     in Mix for (docs/spec/music/editor.md, Tracks in the panel › Mix for). -->
<script lang="ts">
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import type { AutoPattern, Section, Track } from '@gladoffice/music-core'
  import { noteName } from './names'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  interface Props {
    track: Track
    strings: MusicStrings
    section: Section | null
    apply(ops: unknown[]): boolean
  }
  const { track, strings, section, apply }: Props = $props()

  const uid = $props.id()
  const t = (key: MusicKey) => translate(strings, key)
  /** the section's own pattern, null when the track is silenced there */
  const own = $derived(section?.patterns?.[track.id])
  const pattern = $derived(own ?? track.pattern)

  function write(next: AutoPattern | 'inherit'): boolean {
    const where = section ? { section: section.id } : {}
    return apply([{ op: 'setTrackPattern', track: track.id, pattern: next, ...where }])
  }
</script>

{#if pattern && pattern.role !== 'drums'}
  {#if pattern.role === 'arp'}
    <div class="music-field">
      <span id="{uid}-arp">{t('arpRate')}</span>
      <LazySelect
        labelledby="{uid}-arp"
        value={String(pattern.rate)}
        options={[
          { value: '4', label: t('durQuarter') },
          { value: '8', label: t('durEighth') },
          { value: '16', label: t('dur16th') },
        ]}
        onchange={(event) =>
          write({ ...pattern, rate: Number(event.currentTarget.value) as 4 | 8 | 16 })}
      />
    </div>
  {/if}
  <label class="music-field with-note">
    <span title={t('register')}>{t('register')}</span>
    <input
      type="number"
      min="12"
      max="100"
      value={pattern.low}
      onchange={(event) => {
        const input = event.currentTarget
        // an emptied field would read as 0, a note the op takes
        const fits = input.value !== '' && input.validity.valid
        if (!fits || !write({ ...pattern, low: Number(input.value) }))
          input.value = String(pattern.low)
      }}
    />
    <output>{noteName(pattern.low)}</output>
  </label>
  {#if own !== undefined}
    <div class="music-field wide">
      {#if !own}<span>{t('style_none')}</span>{/if}
      <button type="button" class="music-tool" onclick={() => write('inherit')}
        >↺ {t('likeWholeSong')}</button
      >
    </div>
  {/if}
{/if}
