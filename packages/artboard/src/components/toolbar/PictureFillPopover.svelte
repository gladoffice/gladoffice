<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ImagePlus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { BackgroundImage, ShapeElement } from '../../types'
  import { t } from '../../i18n'
  import { naturalTile, PICTURE_TYPES, readPicture } from '../picture'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import SliderRow from './SliderRow.svelte'

  /** PowerPoint's Picture or texture fill (docs/spec/editors.md, Picture and texture fill) */
  let { els, ids }: { els: ShapeElement[]; ids: string[] } = $props()

  const image = $derived(els[0]?.fillImage)
  let input = $state<HTMLInputElement>()

  const setImage = (next: BackgroundImage | undefined, transient = false, targets = ids) =>
    editor.updateElements(
      targets,
      (el) => {
        if (el.type !== 'shape') return
        // a picture replaces a hand-drawn fill
        if (next) {
          el.fillImage = next
          delete el.fillSketch
        } else delete el.fillImage
      },
      { transient },
    )

  async function pick(file: File | undefined) {
    // the selection can change while the file is read
    const targets = ids
    const old = image
    const src = await readPicture(file)
    if (!src) return
    // a new picture fills the shape (Fill); a replaced one keeps its mode
    const mode = old?.mode ?? 'fill'
    const next: BackgroundImage = {
      src,
      mode,
      ...(mode === 'tile' ? { tile: await naturalTile(src) } : {}),
      ...(old?.transparency ? { transparency: old.transparency } : {}),
    }
    setImage(next, false, targets)
  }

  async function setMode(mode: BackgroundImage['mode']) {
    if (!image || image.mode === mode) return
    const targets = ids
    const old = image
    const tile = mode === 'tile' ? (image.tile ?? (await naturalTile(image.src))) : undefined
    const next: BackgroundImage = { ...old, mode }
    if (tile) next.tile = tile
    else delete next.tile
    setImage(next, false, targets)
  }

  const BUTTON = 'artboard-tool-btn button'
</script>

<Popover width={248}>
  {#snippet trigger(open)}
    <IconBtn
      data-toolbar-picture-fill
      data-command="toolbar.picture-fill.Image or texture fill"
      label={t('Image or texture fill')}
      active={open || !!image}
    >
      <Icon icon={ImagePlus} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="panel" data-picture-fill>
      <div class="row">
        <button
          type="button"
          class="{BUTTON} wide"
          data-command="toolbar.picture-fill.Insert image"
          onclick={() => input?.click()}
        >
          <Icon icon={ImagePlus} size={14} />
          {t('Insert image')}
        </button>
        {#if image}
          <button
            type="button"
            class={BUTTON}
            title={t('Remove image')}
            aria-label={t('Remove image')}
            data-command="toolbar.picture-fill.Remove image"
            onclick={() => setImage(undefined)}
          >
            <Icon icon={Trash2} size={14} />
          </button>
        {/if}
      </div>
      <input
        bind:this={input}
        type="file"
        accept={PICTURE_TYPES}
        aria-label={t('Insert image')}
        data-picture-fill-file
        data-command="toolbar.picture-fill.Insert image"
        class="file"
        onchange={(e) => {
          void pick(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      {#if image}
        <Segmented
          options={[
            {
              value: 'fill',
              label: t('Fill|picture covers the page'),
              command: 'toolbar.picture-fill.Fill|picture covers the page',
            },
            { value: 'stretch', label: t('Stretch'), command: 'toolbar.picture-fill.Stretch' },
            { value: 'tile', label: t('Tile'), command: 'toolbar.picture-fill.Tile' },
          ]}
          value={image.mode}
          onChange={(m) => void setMode(m)}
        />
        <SliderRow
          label={t('Transparency')}
          command="toolbar.picture-fill.Transparency"
          display="{Math.round((image.transparency ?? 0) * 100)}%"
          value={Math.round((image.transparency ?? 0) * 100)}
          min={0}
          max={100}
          onChange={(v) => setImage({ ...image, transparency: v / 100 }, true)}
        />
      {/if}
    </div>
  {/snippet}
</Popover>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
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

  /* a tool button (editor.css) that fills its row */
  .button {
    flex-shrink: 1;
    justify-content: center;
  }
</style>
