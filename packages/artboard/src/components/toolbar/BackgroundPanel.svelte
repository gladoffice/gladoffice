<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ImagePlus, ListMusic, RotateCcw, Trash2 } from 'lucide'
  import { ui } from '../uiState.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import { isVideo } from '../../video/model'
  import type { BackgroundImage } from '../../types'
  import { naturalTile, PICTURE_TYPES, readPicture } from '../picture'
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

  async function pick(file: File | undefined) {
    const src = await readPicture(file)
    if (!src) return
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

  const BUTTON = 'button'
</script>

<div class="background-panel" data-background-panel>
  <div>
    <span class="caption">{t('Image')}</span>
    <div class="row">
      <button type="button" class="{BUTTON} wide" onclick={() => input?.click()}>
        <Icon icon={ImagePlus} size={14} />
        {image ? t('Replace image') : t('Insert image')}
      </button>
      {#if image}
        <button
          type="button"
          class={BUTTON}
          title={t('Remove image')}
          aria-label={t('Remove image')}
          onclick={() => editor.setPageBackgroundImage(undefined)}
        >
          <Icon icon={Trash2} size={14} />
        </button>
      {/if}
    </div>
    <input
      bind:this={input}
      type="file"
      accept={PICTURE_TYPES}
      aria-label={t('Background image')}
      data-background-file
      class="file"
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
    <label class="label">
      {t('Hide background graphics')}
      <Switch
        label={t('Hide background graphics')}
        on={masters.every((e) => e.hidden)}
        onChange={(hide) => editor.setBackgroundGraphicsHidden(hide)}
      />
    </label>
  {/if}

  {#if !isVideo(editor.doc)}
    <!-- a video adds sound on its timeline's lanes only (docs/spec/video.md, 3) -->
    <button
      type="button"
      class={BUTTON}
      data-background-music
      onclick={() => (ui.dialog = 'background-music')}
    >
      <Icon icon={ListMusic} size={14} />
      {t('Add background music')}
    </button>
  {/if}

  <div class="footer">
    <button type="button" class="{BUTTON} wide" onclick={() => editor.resetPageBackground()}>
      <Icon icon={RotateCcw} size={14} />
      {t('Reset background')}
    </button>
    {#if editor.doc.pages.length > 1}
      <button
        type="button"
        class="{BUTTON} wide"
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

<style>
  .background-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .caption {
    margin-bottom: 0.375rem;
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-500);
  }

  .row {
    display: flex;
    gap: 0.5rem;
  }

  .wide {
    flex: 1;
  }

  .file {
    display: none;
  }

  .label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .footer {
    display: flex;
    gap: 0.5rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-top: 0.75rem;
  }

  .button {
    display: flex;
    height: 2rem;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.625rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .button:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
