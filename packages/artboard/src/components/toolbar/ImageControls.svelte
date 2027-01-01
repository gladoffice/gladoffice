<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { Crop, ImagePlus, SlidersHorizontal, Squircle } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { NEUTRAL_FILTERS, type ImageElement, type ImageFilters } from '../../types'
  import { locale, t } from '../../i18n'
  import { documentLang } from '../../layout/direction'
  import { blobToDataUrl } from '../../export/images'
  import { replaceImageFromFile } from '../canvas/placeholders'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import EffectsPopover from './EffectsPopover.svelte'
  import FlipButtons from './FlipButtons.svelte'
  import GeneratePictureButton from './GeneratePictureButton.svelte'
  import GeneratedControls from './GeneratedControls.svelte'
  import SliderRow from './SliderRow.svelte'
  import GrainControls from './GrainControls.svelte'
  import ShapeGrid from '../pickers/ShapeGrid.svelte'
  import { MASKS, maskChoice, roundedRadius } from '../../utils/mask'
  import { GHOST_BTN } from './shared'
  import { ui } from '../uiState.svelte'
  import { getEditorConfig, type PictureChoice } from '../config'
  import SuggestedPictures from './SuggestedPictures.svelte'
  import { errorToast } from '../overlays.svelte'
  import { FEATURE_LIVING } from '@gladoffice/platform/features'
  import { openLivingPanel } from '../panels/living-open'

  let { els, ids }: { els: ImageElement[]; ids: string[] } = $props()

  const FILTER_ROWS: {
    key: keyof ImageFilters
    label: string
    min: number
    max: number
    step?: number
    suffix?: string
  }[] = [
    { key: 'brightness', label: 'Brightness', min: 0, max: 200 },
    { key: 'contrast', label: 'Contrast', min: 0, max: 200 },
    { key: 'saturate', label: 'Saturation', min: 0, max: 200 },
    { key: 'blur', label: 'Blur', min: 0, max: 20, step: 0.5, suffix: 'px' },
    { key: 'grayscale', label: 'Grayscale', min: 0, max: 100 },
    { key: 'sepia', label: 'Sepia', min: 0, max: 100 },
    { key: 'hueRotate', label: 'Hue rotate', min: 0, max: 360, suffix: '°' },
  ]

  const img = $derived(els[0])
  const single = $derived(els.length === 1)
  let fileInput = $state<HTMLInputElement>()

  const update = (fn: (el: ImageElement) => void) =>
    editor.updateElements(ids, (el) => {
      if (el.type === 'image') fn(el)
    })

  /** Crop to shape (docs/spec/editors.md, Pictures cut to a shape): the circle and the
   * rounded rectangle are radii, the other shapes masks; none is a rectangle */
  const cropToShape = (choice: string | null) =>
    update((el) => {
      delete el.mask
      if (choice === 'circle') el.radius = 'circle'
      else if (choice === 'rounded-rect') el.radius = roundedRadius(el)
      else {
        el.radius = 0
        if (choice) el.mask = choice
      }
    })

  // with an image library Replace suggests pictures (editors.md, Library pictures)
  const templates = getEditorConfig()?.templates
  const pictures = templates?.pictures
  const suggests = $derived(!!pictures && single)

  /** a library picture, copied into the document as the template's pictures are */
  const useLibraryPicture = async (choice: PictureChoice) => {
    // the selection can change before the picture arrives
    const targets = ids
    try {
      const response = await fetch(pictures!.url(choice.name))
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const src = await blobToDataUrl(await response.blob())
      const alt = await pictures!.describe?.(choice.name, documentLang(editor.doc, locale.current))
      editor.apart(() =>
        editor.setImageSource(targets, src, choice.aspect, choice.name, undefined, alt),
      )
    } catch (error) {
      errorToast(t('Suggested images could not be loaded.'), error)
    }
  }
</script>

{#if single && img.generated}
  <!-- icons and QR codes edit their recipe, not pixels -->
  <GeneratedControls el={img} />
  <FlipButtons {ids} type="image" />
  <EffectsPopover {els} />
{:else}
  {#if single && img.src}
    <button
      type="button"
      title={t('Crop image')}
      data-command="toolbar.image.Crop"
      class={GHOST_BTN}
      onclick={() => editor.startCrop(img.id)}
    >
      <Icon icon={Crop} size={14} />
      {t('Crop')}
    </button>
  {/if}

  <Popover width={264}>
    {#snippet trigger(open)}
      <button
        type="button"
        title={t('Image filters')}
        data-command="toolbar.image.Filters"
        class="{GHOST_BTN} {open ? 'open' : ''}"
      >
        <Icon icon={SlidersHorizontal} size={14} />
        {t('Filters')}
      </button>
    {/snippet}
    {#snippet children()}
      <div class="panel">
        {#each FILTER_ROWS as f (f.key)}
          <SliderRow
            label={t(f.label)}
            command="toolbar.image.Filters"
            display="{img.filters[f.key]}{f.suffix ?? ''}"
            value={img.filters[f.key]}
            min={f.min}
            max={f.max}
            step={f.step ?? 1}
            onChange={(v) => update((el) => (el.filters = { ...el.filters, [f.key]: v }))}
          />
        {/each}
        <GrainControls
          grain={img.grain}
          command="toolbar.image.Texture"
          onChange={(grain) =>
            update((el) => {
              if (grain) el.grain = grain
              else delete el.grain
            })}
        />
        <button
          type="button"
          title={t('Reset all filters')}
          data-command="toolbar.image.Reset"
          class="reset-filters"
          onclick={() => update((el) => (el.filters = { ...NEUTRAL_FILTERS }))}
        >
          {t('Reset')}
        </button>
      </div>
    {/snippet}
  </Popover>

  <NumberField
    label={t('Radius')}
    command="toolbar.image.Radius"
    value={typeof img.radius === 'number' ? img.radius : 0}
    min={0}
    max={200}
    width={28}
    onCommit={(v) =>
      update((el) => {
        el.radius = v
        delete el.mask
      })}
  />
  <Popover width={232}>
    {#snippet trigger(open)}
      <IconBtn
        data-crop-to-shape
        data-command="toolbar.image.Crop to shape"
        label={t('Crop to shape')}
        active={open || !!maskChoice(img)}
      >
        <Icon icon={Squircle} size={15} />
      </IconBtn>
    {/snippet}
    {#snippet children(close)}
      <div class="shape-menu" data-crop-to-shape-menu>
        <div class="no-shape">
          <button
            type="button"
            data-shape="none"
            aria-pressed={!maskChoice(img)}
            class="menu-btn {maskChoice(img) ? '' : 'no-mask'}"
            onclick={() => {
              cropToShape(null)
              close()
            }}>{t('None')}</button
          >
        </div>
        <ShapeGrid
          ids={MASKS}
          current={maskChoice(img)}
          onPick={(id) => {
            cropToShape(id)
            close()
          }}
        />
      </div>
    {/snippet}
  </Popover>

  <FlipButtons {ids} type="image" />
  <EffectsPopover {els} />

  {#if suggests && pictures}
    <Popover width={300} align="end">
      {#snippet trigger(open)}
        <button
          type="button"
          title={img.src ? t('Replace image') : t('Upload image')}
          class="{GHOST_BTN} {open ? 'open' : ''}"
          data-replace-picture
          data-command={img.src ? 'toolbar.image.Replace image' : 'toolbar.image.Upload image'}
        >
          <Icon icon={ImagePlus} size={14} />
          {img.src ? t('Replace') : t('Upload image')}
        </button>
      {/snippet}
      {#snippet children(close)}
        <div class="panel" data-replace-menu>
          <button
            type="button"
            class="menu-btn"
            data-command="toolbar.image.Upload image"
            onclick={() => {
              close()
              fileInput?.click()
            }}>{t('Upload image')}</button
          >
          <SuggestedPictures
            {img}
            {pictures}
            {templates}
            onPick={(choice) => {
              close()
              void useLibraryPicture(choice)
            }}
          />
        </div>
      {/snippet}
    </Popover>
  {:else}
    <button
      type="button"
      title={img.src ? t('Replace image') : t('Upload image')}
      class={GHOST_BTN}
      data-command={img.src ? 'toolbar.image.Replace image' : 'toolbar.image.Upload image'}
      onclick={() => fileInput?.click()}
    >
      <Icon icon={ImagePlus} size={14} />
      {img.src ? t('Replace') : t('Upload image')}
    </button>
  {/if}
  <input
    bind:this={fileInput}
    type="file"
    accept="image/*"
    data-command="toolbar.image.Upload image"
    class="file-input"
    onchange={(e) => {
      const file = e.currentTarget.files?.[0]
      if (file) void replaceImageFromFile(ids, file)
      e.currentTarget.value = ''
    }}
  />
{/if}
{#if single && !img.generated && img.equation === undefined}
  <GeneratePictureButton id={img.id} command="toolbar.image.Generate a picture" look={GHOST_BTN} />
{/if}
{#if single && img.src && !img.generated && img.equation === undefined}
  <button
    type="button"
    data-upscale-open
    data-command="toolbar.image.Smart Upscale"
    class={GHOST_BTN}
    onclick={() => (ui.dialog = 'upscale-picture')}>{t('Smart Upscale')}</button
  >
  <button
    type="button"
    data-remove-background-open
    data-command="toolbar.image.Remove background"
    class={GHOST_BTN}
    onclick={() => (ui.dialog = 'remove-background')}>{t('Remove background')}</button
  >
  {#if FEATURE_LIVING}
    <!-- docs/spec/living-photo.md, 4.1 -->
    <button
      type="button"
      data-command="image.living"
      class={GHOST_BTN}
      onclick={() => openLivingPanel(img.id)}>{t('Living Photo')}</button
    >
  {/if}
{/if}
{#if single && img.equation !== undefined}
  <button
    type="button"
    data-edit-equation
    data-command="toolbar.image.Edit equation"
    class={GHOST_BTN}
    onclick={() => (ui.dialog = 'equation')}>{t('Edit equation')}</button
  >
{/if}
{#if single && img.zoom}
  <!-- Zoom Tools › Return to Zoom -->
  <button
    type="button"
    data-zoom-return-toggle
    data-command="toolbar.image.Return to zoom"
    aria-pressed={!!img.zoom.return}
    class={GHOST_BTN}
    onclick={() =>
      editor.updateElements([img.id], (el) => {
        if (el.type !== 'image' || !el.zoom) return
        if (el.zoom.return) delete el.zoom.return
        else el.zoom.return = true
      })}
  >
    {t('Return to zoom')}
  </button>
{/if}

<style>
  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .panel {
    padding: 0.75rem;
  }

  .reset-filters {
    margin-top: 0.25rem;
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .reset-filters:hover {
      background-color: var(--color-ink-50);
    }
  }

  .shape-menu {
    padding-bottom: 0.75rem;
  }

  .no-shape {
    padding-inline: 0.75rem;
    padding-top: 0.75rem;
    padding-bottom: 0.25rem;
  }

  .menu-btn {
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .menu-btn:hover {
      background-color: var(--color-ink-50);
    }
  }

  .no-mask {
    background-color: var(--color-brand-50);
  }

  .file-input {
    display: none;
  }
</style>
