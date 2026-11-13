<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { CaptionStyle } from '../../types'
  import { CAPTION_SIZE_MAX, CAPTION_SIZE_MIN, captionStyle } from '../../video/captions'
  import { setCaptionsStyle } from '../../video/ops'
  import FontPickerPopover from '../pickers/FontPickerPopover.svelte'
  import Segmented from '../ui/Segmented.svelte'

  /**
   * Caption style (docs/spec/video.md, 10): font, size, colour, what is behind the text and
   * where the captions sit; each change one undo step, `onChange` after it (the row shows
   * the result on the preview stage).
   */
  let { onChange }: { onChange?: () => void } = $props()

  const style = $derived(captionStyle(editor.doc))
  const set = (patch: Partial<CaptionStyle>) => {
    setCaptionsStyle(patch)
    onChange?.()
  }
  const percent = (size: number) => Math.round(size * 1000) / 10
  const ROW = 'flex items-center justify-between gap-3'
  const LABEL = 'text-xs text-ink-600'
</script>

<div class="flex w-64 flex-col gap-2.5 text-xs" data-caption-style>
  <div class={ROW}>
    <span class={LABEL}>{t('Font')}</span>
    <FontPickerPopover value={style.font} onChange={(font) => set({ font })} />
  </div>
  <label class={ROW}>
    <span class={LABEL}>{t('Size')}</span>
    <span class="flex items-center gap-2">
      <input
        type="range"
        min={CAPTION_SIZE_MIN * 100}
        max={CAPTION_SIZE_MAX * 100}
        step="0.5"
        value={percent(style.size)}
        class="w-28"
        aria-label={t('Size')}
        data-caption-size
        onchange={(e) => set({ size: Number(e.currentTarget.value) / 100 })}
      />
      <span class="w-9 text-right tabular-nums text-ink-500">{percent(style.size)}%</span>
    </span>
  </label>
  <label class={ROW}>
    <span class={LABEL}>{t('Text color')}</span>
    <input
      type="color"
      value={/^#[0-9a-f]{6}$/i.test(style.color) ? style.color : '#ffffff'}
      class="h-7 w-10 rounded border border-ink-200 bg-surface"
      aria-label={t('Text color')}
      data-caption-color
      onchange={(e) => set({ color: e.currentTarget.value.toUpperCase() })}
    />
  </label>
  <div class={ROW}>
    <span class={LABEL}>{t('Behind the text')}</span>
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
  <div class={ROW}>
    <span class={LABEL}>{t('Position')}</span>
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
  /* the size slider 24 px high */
  input[type='range'] {
    height: 24px;
  }
  input[type='range'],
  input[type='color'] {
    cursor: pointer;
  }
</style>
