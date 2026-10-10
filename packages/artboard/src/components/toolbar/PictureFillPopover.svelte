<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ImagePlus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { BackgroundImage, ShapeElement } from '../../types'
  import { t } from '../../i18n'
  import { TEXTURES, textureFill, type TextureId } from '../../utils/textures'
  import { designScale } from '../actions'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import SliderRow from './SliderRow.svelte'

  /** PowerPoint's Picture or texture fill (docs/spec/editors.md, Picture and texture fill) */
  let { els, ids }: { els: ShapeElement[]; ids: string[] } = $props()

  const image = $derived(els[0]?.fillImage)
  let input = $state<HTMLInputElement>()

  const TEXTURE_NAMES: Record<TextureId, string> = {
    canvas: 'Canvas',
    denim: 'Denim',
    paper: 'Paper',
    sand: 'Sand',
    marble: 'Marble',
    granite: 'Granite',
    cork: 'Cork',
    wood: 'Wood',
  }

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

  const read = (file: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
  /** one tile at the picture's own size */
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
    // a picture of one's own stretches over the shape, as in PowerPoint
    setImage({
      src: await read(file),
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

  const BUTTON =
    'flex h-8 items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50'
</script>

<Popover width={248}>
  {#snippet trigger(open)}
    <span class="contents" data-toolbar-picture-fill>
      <IconBtn label={t('Picture or texture fill')} active={open || !!image}>
        <Icon icon={ImagePlus} size={15} />
      </IconBtn>
    </span>
  {/snippet}
  {#snippet children()}
    <div class="flex flex-col gap-3 p-3 text-xs" data-picture-fill>
      <div class="flex gap-2">
        <button type="button" class="{BUTTON} flex-1" onclick={() => input?.click()}>
          <Icon icon={ImagePlus} size={14} />
          {t('Insert picture')}
        </button>
        {#if image}
          <button
            type="button"
            class={BUTTON}
            title={t('Remove picture')}
            aria-label={t('Remove picture')}
            onclick={() => setImage(undefined)}
          >
            <Icon icon={Trash2} size={14} />
          </button>
        {/if}
      </div>
      <input
        bind:this={input}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml"
        aria-label={t('Insert picture')}
        data-picture-fill-file
        class="hidden"
        onchange={(e) => {
          void pick(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <span class="font-semibold text-ink-500">{t('Texture')}</span>
      <div class="grid grid-cols-4 gap-1.5">
        {#each TEXTURES as id (id)}
          {@const fill = textureFill(id)}
          <button
            type="button"
            data-texture={id}
            title={t(TEXTURE_NAMES[id])}
            aria-label={t(TEXTURE_NAMES[id])}
            class="h-9 rounded-md border border-ink-200 transition-transform hover:scale-105"
            style:background-image="url({fill.src})"
            style:background-size="48px"
            onclick={() => setImage(textureFill(id, designScale()))}
          ></button>
        {/each}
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
          onChange={(v) => setImage({ ...image, transparency: v / 100 }, true)}
        />
      {/if}
    </div>
  {/snippet}
</Popover>
