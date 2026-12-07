<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { CaptionStyle } from '../../types'
  import { CAPTION_SIZE_MAX, CAPTION_SIZE_MIN, captionStyle } from '../../video/captions'
  import { setCaptionsStyle } from '../../video/ops'
  import FontPickerPopover from '../pickers/FontPickerPopover.svelte'
  import Segmented from '../ui/Segmented.svelte'

  /**
   * Caption style (docs/spec/video.md, 10): font, size, colour (the spoken and the coming
   * words' of a word-timed cue beside it), what is behind the text and where the captions sit; each change one undo step, `onChange` after it (the row shows
   * the result on the preview stage).
   */
  let { onChange }: { onChange?: () => void } = $props()

  const style = $derived(captionStyle(editor.doc))
  const set = (patch: Partial<CaptionStyle>) => {
    setCaptionsStyle(patch)
    onChange?.()
  }
  const percent = (size: number) => Math.round(size * 1000) / 10
  /** a colour field's value: the colour in lower case (white when it is not #RRGGBB) */
  const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#ffffff')
  const KARAOKE = [
    { key: 'readColor', label: 'Spoken words', data: 'data-caption-read-color' },
    { key: 'unreadColor', label: 'Words to come', data: 'data-caption-unread-color' },
  ] as const
</script>

<div class="caption-style" data-caption-style>
  <div class="style-row">
    <span class="style-label">{t('Font')}</span>
    <FontPickerPopover value={style.font} onChange={(font) => set({ font })} />
  </div>
  <label class="style-row">
    <span class="style-label">{t('Size')}</span>
    <span class="size-control">
      <input
        type="range"
        min={CAPTION_SIZE_MIN * 100}
        max={CAPTION_SIZE_MAX * 100}
        step="0.5"
        value={percent(style.size)}
        class="caption-size artboard-range"
        aria-label={t('Size')}
        data-caption-size
        onchange={(e) => set({ size: Number(e.currentTarget.value) / 100 })}
      />
      <span class="size-value">{percent(style.size)}%</span>
    </span>
  </label>
  <div class="style-row">
    <span class="style-label">{t('Text color')}</span>
    <ColorDropdown
      label={t('Text color')}
      value={hex(style.color)}
      live={false}
      data-caption-color=""
      onPick={(c) => {
        if (c) set({ color: c.toUpperCase() })
      }}
    />
  </div>
  <!-- word-timed cues: the words already spoken and the rest (absent: the text colour) -->
  {#each KARAOKE as k (k.key)}
    <div class="style-row">
      <span class="style-label">{t(k.label)}</span>
      <ColorDropdown
        label={t(k.label)}
        value={hex(style[k.key] ?? style.color)}
        live={false}
        {...{ [k.data]: '' }}
        onPick={(c) => {
          if (c) set({ [k.key]: c.toUpperCase() })
        }}
      />
    </div>
  {/each}
  <div class="style-row">
    <span class="style-label">{t('Behind the text')}</span>
    <Segmented
      options={[
        { value: 'plate', label: t('Plate') },
        { value: 'outline', label: t('Outline') },
        { value: 'none', label: t('None') },
      ]}
      value={style.background}
      onChange={(background) => set({ background })}
    />
  </div>
  <div class="style-row">
    <span class="style-label">{t('Position')}</span>
    <Segmented
      options={[
        { value: 'bottom', label: t('Bottom') },
        { value: 'top', label: t('Top') },
      ]}
      value={style.position}
      onChange={(position) => set({ position })}
    />
  </div>
</div>

<style>
  .caption-style {
    display: flex;
    width: 16rem;
    flex-direction: column;
    gap: 0.625rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .size-control {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .caption-size {
    width: 7rem;
  }

  .size-value {
    width: 2.25rem;
    text-align: right;
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .style-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .style-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  /* the size slider 24 px high */
  input[type='range'] {
    height: 24px;
  }
  input[type='range'] {
    cursor: pointer;
  }
</style>
