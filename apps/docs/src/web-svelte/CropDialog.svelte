<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { cropImageDataUrl } from '@gladoffice/docs-core/editor/image-actions'
  import PictureDialog from './PictureDialog.svelte'
  import { createPictureDialogSession } from './picture-dialog-session.svelte'
  import {
    CROP_HANDLES,
    PREVIEW_MAX,
    fitCropPreview,
    moveCrop,
    type PictureDialogProps,
    type CropRect,
    type CropHandle,
  } from './picture-dialog-model'
  import { isComposing } from '@gladoffice/ui/composing'

  let props: PictureDialogProps = $props()
  const session = createPictureDialogSession(() => props)
  const t = (key: StringKey) => translate(props.lang, key)
  let loaded = $state(false)
  let error = $state<StringKey | null>(null)
  let crop = $state<CropRect>({ l: 0, t: 0, r: 1, b: 1 })
  let view = $state<{ w: number; h: number } | null>(null)
  let image: HTMLImageElement | null = null
  let drag: { handle: CropHandle; startX: number; startY: number; start: CropRect } | null = null
  const disabled = $derived(!loaded || !!error || !session.writable)

  function updateView() {
    if (!image) return
    const maxWidth = Math.max(1, Math.min(PREVIEW_MAX, window.innerWidth - 92))
    const maxHeight = Math.max(1, Math.min(PREVIEW_MAX, window.innerHeight - 220))
    view = fitCropPreview(image.naturalWidth, image.naturalHeight, maxWidth, maxHeight)
    drag = null
  }
  /** Pointer events: a mouse, a finger or a pen drags the crop box and its handles. */
  function startDrag(event: PointerEvent, handle: CropHandle) {
    if (event.button !== 0 || disabled) return
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as HTMLElement)
      .closest<HTMLElement>('.crop-view')
      ?.focus({ preventScroll: true })
    drag = { handle, startX: event.clientX, startY: event.clientY, start: { ...crop } }
  }
  function onMove(event: PointerEvent) {
    if (!drag || !view || disabled) return
    crop = moveCrop(
      drag.start,
      drag.handle,
      event.clientX - drag.startX,
      event.clientY - drag.startY,
      view,
    )
  }
  function stopDrag() {
    drag = null
  }
  function cancel() {
    drag = null
    session.cancel()
  }

  onMount(() => {
    let disposed = false
    const img = new Image()
    img.onload = () => {
      if (disposed || !session.valid()) return
      if (!img.naturalWidth || !img.naturalHeight) {
        error = 'ribbonImageLoadFail'
        return
      }
      image = img
      updateView()
      loaded = true
    }
    img.onerror = () => {
      if (!disposed && session.valid()) error = 'ribbonImageLoadFail'
    }
    img.src = props.dataUrl
    document.body.classList.add('docs-crop-active')
    window.addEventListener('resize', updateView)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stopDrag)
    window.addEventListener('pointercancel', stopDrag)
    return () => {
      disposed = true
      image = null
      drag = null
      img.onload = img.onerror = null
      document.body.classList.remove('docs-crop-active')
      window.removeEventListener('resize', updateView)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stopDrag)
      window.removeEventListener('pointercancel', stopDrag)
    }
  })
  async function apply() {
    if (disabled || !session.valid() || !image) return
    try {
      await session.apply(cropImageDataUrl(image, crop, props.dataUrl))
    } catch {
      error = 'ribbonImageProcessFail'
    }
  }
  function keydown(event: KeyboardEvent) {
    if (
      isComposing(event) ||
      event.defaultPrevented ||
      event.key !== 'Enter' ||
      (event.target as HTMLElement).closest('button')
    )
      return
    event.preventDefault()
    event.stopPropagation()
    void apply()
  }
</script>

<PictureDialog
  label={t('ribbonCrop')}
  lang={props.lang}
  onClose={cancel}
  returnFocus={props.returnFocus}
  crop
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div onkeydown={keydown}>
    <div class="picture-preview">
      {#if error}
        <span class="picture-error" role="alert">{t(error)}</span>
      {:else if loaded && view}
        <div
          role="group"
          aria-label={t('ribbonCrop')}
          tabindex="-1"
          class="crop-view"
          style:width={`${view.w}px`}
          style:height={`${view.h}px`}
        >
          <img
            src={props.dataUrl}
            width={view.w}
            height={view.h}
            draggable="false"
            alt={t('ribbonCrop')}
          />
          <div
            class="crop-mask"
            style:top="0"
            style:left="0"
            style:width="100%"
            style:height={`${crop.t * 100}%`}
          ></div>
          <div
            class="crop-mask"
            style:bottom="0"
            style:left="0"
            style:width="100%"
            style:height={`${(1 - crop.b) * 100}%`}
          ></div>
          <div
            class="crop-mask"
            style:top={`${crop.t * 100}%`}
            style:left="0"
            style:width={`${crop.l * 100}%`}
            style:height={`${(crop.b - crop.t) * 100}%`}
          ></div>
          <div
            class="crop-mask"
            style:top={`${crop.t * 100}%`}
            style:right="0"
            style:width={`${(1 - crop.r) * 100}%`}
            style:height={`${(crop.b - crop.t) * 100}%`}
          ></div>
          <div
            role="presentation"
            data-crop-handle="move"
            class="crop-selection"
            style:left={`${crop.l * 100}%`}
            style:top={`${crop.t * 100}%`}
            style:width={`${(crop.r - crop.l) * 100}%`}
            style:height={`${(crop.b - crop.t) * 100}%`}
            onpointerdown={(event) => startDrag(event, 'move')}
          >
            {#each CROP_HANDLES as handle}
              <div
                role="presentation"
                data-crop-handle={handle}
                class={`crop-handle ${handle}`}
                onpointerdown={(event) => startDrag(event, handle)}
              ></div>
            {/each}
          </div>
        </div>
      {:else}
        <span class="picture-loading">{t('ribbonLoading')}</span>
      {/if}
    </div>
    <div class="picture-hint">{t('ribbonCropHint')}</div>
    <div class="gladoffice-dialog-actions">
      <button onclick={cancel}>{t('ribbonCancel')}</button>
      <button class="gladoffice-dialog-primary" onclick={apply} {disabled}
        >{t('ribbonApply')}</button
      >
    </div>
  </div>
</PictureDialog>

<style>
  .crop-view {
    position: relative;
    user-select: none;
    /* a touch drag moves the crop box instead of scrolling the page */
    touch-action: none;
    flex-shrink: 0;
  }
  img {
    display: block;
  }
  .crop-mask {
    position: absolute;
    background: var(--color-bg-overlay);
  }
  .crop-selection {
    position: absolute;
    border: 1.5px solid var(--accent);
    box-sizing: border-box;
    cursor: move;
  }
  .crop-handle {
    position: absolute;
    width: 10px;
    height: 10px;
    background: var(--surface);
    border: 1.5px solid var(--accent);
    border-radius: 2px;
    box-sizing: border-box;
    z-index: 2;
  }
  .nw,
  .ne,
  .n {
    top: -5px;
  }
  .sw,
  .se,
  .s {
    bottom: -5px;
  }
  .nw,
  .sw,
  .w {
    left: -5px;
  }
  .ne,
  .se,
  .e {
    right: -5px;
  }
  .n,
  .s {
    left: 50%;
    margin-left: -5px;
    cursor: ns-resize;
  }
  .e,
  .w {
    top: 50%;
    margin-top: -5px;
    cursor: ew-resize;
  }
  .nw,
  .se {
    cursor: nwse-resize;
  }
  .ne,
  .sw {
    cursor: nesw-resize;
  }
</style>
