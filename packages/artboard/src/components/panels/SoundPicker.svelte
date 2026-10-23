<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Play } from 'lucide'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { previewSound } from '../../sound/player'
  import { SFX, SOUND_LABELS, isSfxId, sfxInfo } from '../../sound/sounds'
  import type { EffectSound } from '../../types'
  import Icon from '../ui/Icon.svelte'

  /**
   * The Sound row of the Animate panel (docs/spec/sound-effects.md, UI): None, the built-in
   * sounds sorted by their label in the UI language, and an imported sound when the value is
   * one; ▶ plays the chosen sound once. Picking never plays anything.
   */
  let {
    value,
    onChange,
  }: {
    value: EffectSound | undefined
    onChange: (sound: EffectSound | undefined) => void
  } = $props()

  /** the option an imported sound shows as */
  const IMPORTED = 'imported'
  const options = $derived.by(() => {
    const lang = locale.current
    return SFX.map((s) => ({ id: s.id, label: t(SOUND_LABELS[s.id]) })).sort((a, b) =>
      a.label.localeCompare(b.label, lang),
    )
  })
  /** who made the chosen sound, and a recording's licence (docs/spec/sound-effects.md) */
  const credit = $derived.by(() => {
    if (typeof value !== 'string' || !isSfxId(value)) return ''
    const info = sfxInfo(value)
    const by = t('By {author}', { author: info.author })
    return info.recorded ? `${by} · ${info.recorded.licence}` : by
  })
  const selected = $derived(value === undefined ? '' : typeof value === 'string' ? value : IMPORTED)
</script>

<div class="space-y-1" data-sound-picker>
  <div class="flex items-center gap-2">
    <label class="flex min-w-0 flex-1 items-center gap-2">
      <span class="shrink-0 text-ink-600">{t('Sound')}</span>
      <select
        data-sound
        title={credit || undefined}
        class="h-7 min-w-0 flex-1 cursor-pointer rounded-md border border-ink-200 bg-surface px-1.5 text-ink-700"
        value={selected}
        onchange={(e) => {
          const v = e.currentTarget.value
          if (v === IMPORTED) return
          onChange(isSfxId(v) ? v : undefined)
        }}
      >
        <option value="">{t('None')}</option>
        {#if value !== undefined && typeof value !== 'string'}
          <option value={IMPORTED}>{t('{name} (from the file)', { name: value.name })}</option>
        {/if}
        {#each options as o (o.id)}
          <option value={o.id}>{o.label}</option>
        {/each}
      </select>
    </label>
    <button
      type="button"
      data-sound-preview
      aria-label={t('Play sound')}
      title={t('Play sound')}
      disabled={value === undefined}
      onclick={() => value !== undefined && previewSound(value)}
      class="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-ink-100 text-ink-700 hover:bg-ink-200 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Icon icon={Play} size={12} />
    </button>
  </div>
  {#if credit}
    <p class="truncate text-[11px] text-ink-400" data-sound-credit title={credit}>{credit}</p>
  {/if}
</div>
