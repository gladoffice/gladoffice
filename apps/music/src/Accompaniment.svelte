<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Tracks tab's rows for the whole band: its style and its drum fills
     (docs/spec/music/editor.md, Accompaniment styles). -->
<script lang="ts">
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import {
    DRUM_PARTS,
    fittingStyles,
    type AccompanimentStyleId,
    type MusicDoc,
    type Section,
  } from '@gladoffice/music-core'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  interface Props {
    doc: MusicDoc
    strings: MusicStrings
    /** the section chosen in Mix for: a style is for it alone */
    section: Section | null
    apply(ops: unknown[]): boolean
  }
  const { doc, strings, section, apply }: Props = $props()

  const t = (key: MusicKey) => translate(strings, key)
  const styles = $derived(fittingStyles(doc))
  /** the tracks with a pattern of the section's own */
  const own = $derived(Object.keys(section?.patterns ?? {}))
  const kit = $derived(
    doc.tracks.some(
      (track) =>
        track.kind === 'auto' && DRUM_PARTS.some((part) => part === track.instrument.preset),
    ),
  )
</script>

<div class="music-mix-for">
  <span>{t('accompanimentStyle')}</span>
  <!-- pick-to-run: a pick applies the style and the list shows "Choose…" again -->
  <LazySelect
    action
    aria-label={t('accompanimentStyle')}
    value=""
    options={[
      { value: '', label: t('chooseStyle') },
      ...(own.length ? [{ value: 'inherit', label: t('likeWholeSong') }] : []),
      { value: 'none', label: t('style_none') },
      ...styles.map((style) => ({
        value: style.id as string,
        label: t(`style_${style.id}`),
      })),
    ]}
    onchange={(event) => {
      const style = event.currentTarget.value as AccompanimentStyleId | 'none' | 'inherit' | ''
      if (style === 'inherit')
        apply(
          own.map((track) => ({
            op: 'setTrackPattern',
            track,
            section: section!.id,
            pattern: 'inherit',
          })),
        )
      else if (style)
        apply([{ op: 'setAccompanimentStyle', style, ...(section ? { section: section.id } : {}) }])
    }}
  />
</div>
{#if kit}
  <label class="music-check" title={t('drumFillsHint')}>
    <input
      type="checkbox"
      checked={!!doc.global.fills}
      onchange={(event) => apply([{ op: 'setGlobal', fills: event.currentTarget.checked }])}
    />
    <span>{t('drumFills')}</span>
  </label>
{/if}
