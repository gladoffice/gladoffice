<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'

  /**
   * The size chooser in a new video's empty scene (docs/spec/video.md, 1, The first
   * screen): the three social shapes of the video presets; the others stay in Resize.
   */
  const SIZES = [
    { ratio: '16:9', name: 'Landscape', width: 1920, height: 1080 },
    { ratio: '9:16', name: 'Portrait', width: 1080, height: 1920 },
    { ratio: '1:1', name: 'Square', width: 1080, height: 1080 },
  ] as const

  const choose = (width: number, height: number) => {
    if (editor.doc.width === width && editor.doc.height === height) return
    editor.resizeDoc(width, height, true)
    editor.fit()
  }
</script>

<div
  class="video-size-chooser flex items-center justify-center gap-1.5"
  role="group"
  aria-label={t('Video size')}
  data-video-sizes
>
  {#each SIZES as size (size.ratio)}
    {@const on = editor.doc.width === size.width && editor.doc.height === size.height}
    <button
      type="button"
      class="flex cursor-pointer flex-col items-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors {on
        ? 'border-brand-500 bg-brand-50 text-brand-700'
        : 'border-ink-200 bg-surface text-ink-600 hover:border-ink-300 hover:bg-ink-50'}"
      aria-pressed={on}
      data-video-size={size.ratio}
      onclick={() => choose(size.width, size.height)}
    >
      <!-- the shape itself, 20 px on its long side -->
      <span
        class="block rounded-[2px] border-[1.5px] border-current"
        style:width="{(20 * size.width) / Math.max(size.width, size.height)}px"
        style:height="{(20 * size.height) / Math.max(size.width, size.height)}px"
        aria-hidden="true"
      ></span>
      <span class="tabular-nums">{size.ratio}</span>
      <span class="font-normal">{t(size.name)}</span>
    </button>
  {/each}
</div>
