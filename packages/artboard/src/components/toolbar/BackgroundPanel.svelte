<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ImagePlus, RotateCcw, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import type { BackgroundImage } from '../../types'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Switch from '../ui/Switch.svelte'
  import SliderRow from './SliderRow.svelte'

  /**
   * Format Background (docs/spec/editors.md, Format Background): a picture over the
   * page's colour, stretched or tiled, its transparency, the master's background
   * graphics, reset and apply to all. The colour itself is the swatch beside it.
   */
  const image = $derived(editor.page.backgroundImage)
  const masters = $derived(editor.page.elements.filter((e) => e.master))
  const deck = $derived(resolveKind(editor.doc) === 'deck')
  let input = $state<HTMLInputElement>()

  const read = (file: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
  /** one tile at the picture's own size (a page px a picture px) */
  const naturalTile = (src: string) =>
    new Promise<BackgroundImage['tile']>((resolve) => {
      const img = new Image()
      img.onload = () =>
        resolve(
          img.naturalWidth && img.naturalHeight
            ? { width: img.naturalWidth, height: img.naturalHeight }
            : undefined,
        )
      img.onerror = () => resolve(undefined)
      img.src = src
    })

  async function pick(file: File | undefined) {
    if (!file) return
    if (!/^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/.test(file.type)) {
      toast(t('That file is not a picture'))
      return
    }
    const src = await read(file)
    const mode = image?.mode ?? 'stretch'
    editor.setPageBackgroundImage({
      src,
      mode,
      ...(mode === 'tile' ? { tile: await naturalTile(src) } : {}),
      ...(image?.transparency ? { transparency: image.transparency } : {}),
    })
  }

  async function setMode(mode: BackgroundImage['mode']) {
    if (!image || image.mode === mode) return
    const tile = mode === 'tile' ? (image.tile ?? (await naturalTile(image.src))) : undefined
    const next: BackgroundImage = { ...image, mode }
    if (tile) next.tile = tile
    else delete next.tile
    editor.setPageBackgroundImage(next)
  }

  const BUTTON =
    'flex h-8 items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50'
</script>

<div class="flex flex-col gap-3" data-background-panel>
  <div>
    <span class="mb-1.5 block text-xs font-medium text-ink-500">{t('Picture')}</span>
    <div class="flex gap-2">
      <button type="button" class="{BUTTON} flex-1" onclick={() => input?.click()}>
        <Icon icon={ImagePlus} size={14} />
        {image ? t('Replace image') : t('Insert picture')}
      </button>
      {#if image}
        <button
          type="button"
          class={BUTTON}
          title={t('Remove picture')}
          aria-label={t('Remove picture')}
          onclick={() => editor.setPageBackgroundImage(undefined)}
        >
          <Icon icon={Trash2} size={14} />
        </button>
      {/if}
    </div>
    <input
      bind:this={input}
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml"
      aria-label={t('Background picture')}
      data-background-file
      class="hidden"
      onchange={(e) => {
        void pick(e.currentTarget.files?.[0])
        e.currentTarget.value = ''
      }}
    />
  </div>

  {#if image}
    <Segmented
      options={[
        { value: 'stretch', label: t('Stretch') },
        { value: 'tile', label: t('Tile') },
      ]}
      value={image.mode}
      onChange={(m) => void setMode(m)}
    />
    <SliderRow
      label={t('Transparency')}
      display="{Math.round((image.transparency ?? 0) * 100)}%"
      value={Math.round((image.transparency ?? 0) * 100)}
      min={0}
      max={100}
      onChange={(v) =>
        editor.setPageBackgroundImage({ ...image, transparency: v / 100 }, { transient: true })}
    />
  {/if}

  {#if deck && masters.length}
    <label class="flex items-center justify-between gap-3 text-xs font-medium text-ink-700">
      {t('Hide background graphics')}
      <Switch
        label={t('Hide background graphics')}
        on={masters.every((e) => e.hidden)}
        onChange={(hide) => editor.setBackgroundGraphicsHidden(hide)}
      />
    </label>
  {/if}

  <div class="flex gap-2 border-t border-ink-100 pt-3">
    <button type="button" class="{BUTTON} flex-1" onclick={() => editor.resetPageBackground()}>
      <Icon icon={RotateCcw} size={14} />
      {t('Reset background')}
    </button>
    {#if editor.doc.pages.length > 1}
      <button
        type="button"
        class="{BUTTON} flex-1"
        data-background-all
        onclick={() => {
          editor.applyBackgroundToAll()
          toast(t('Background applied to all pages'))
        }}
      >
        {t('Apply to all pages')}
      </button>
    {/if}
  </div>
</div>
