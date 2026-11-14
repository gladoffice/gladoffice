<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ImagePlus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { BackgroundImage, ShapeElement } from '../../types'
  import { t } from '../../i18n'
  import { naturalTile, PICTURE_TYPES, readPicture } from '../picture'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import SliderRow from './SliderRow.svelte'

  /** PowerPoint's Picture or texture fill (docs/spec/editors.md, Picture and texture fill) */
  let { els, ids }: { els: ShapeElement[]; ids: string[] } = $props()

  const image = $derived(els[0]?.fillImage)
  let input = $state<HTMLInputElement>()

  const setImage = (next: BackgroundImage | undefined, transient = false) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type !== 'shape') return
        if (next) el.fillImage = next
        else delete el.fillImage
      },
      { transient },
    )

  async function pick(file: File | undefined) {
    const src = await readPicture(file)
    if (!src) return
    // a picture of one's own stretches over the shape, as in PowerPoint
    setImage({
      src,
      mode: 'stretch',
      ...(image?.transparency ? { transparency: image.transparency } : {}),
    })
  }

  async function setMode(mode: BackgroundImage['mode']) {
    if (!image || image.mode === mode) return
    const tile = mode === 'tile' ? (image.tile ?? (await naturalTile(image.src))) : undefined
    const next: BackgroundImage = { ...image, mode }
    if (tile) next.tile = tile
    else delete next.tile
    setImage(next)
  }

  const BUTTON = 'button'
</script>

<Popover width={248}>
  {#snippet trigger(open)}
    <IconBtn data-toolbar-picture-fill label={t('Image or texture fill')} active={open || !!image}>
      <Icon icon={ImagePlus} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="panel" data-picture-fill>
      <div class="row">
        <button type="button" class="{BUTTON} wide" onclick={() => input?.click()}>
          <Icon icon={ImagePlus} size={14} />
          {t('Insert image')}
        </button>
        {#if image}
          <button
            type="button"
            class={BUTTON}
            title={t('Remove image')}
            aria-label={t('Remove image')}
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
        class="file"
        onchange={(e) => {
          void pick(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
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
