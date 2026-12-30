<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { flippedCropGeometry } from '../../utils/crop'
  import { pagePlacement } from '../../utils/transform'
  import { startDrag } from '../../utils/drag'
  import { clamp } from '../../utils/geometry'
  import type { ImageElement } from '../../types'

  /** In-place crop: drag to reposition, slider to zoom, ghost shows the overflow. */
  const el = $derived.by(() => {
    const found = editor.croppingId ? findElement(editor.page, editor.croppingId) : undefined
    return found?.type === 'image' ? found : undefined
  })
  const place = $derived(el ? pagePlacement(editor.page, el.id) : null)
  const crop = $derived(el && flippedCropGeometry(el))

  // cropping in the editor uses the cover-fit crop: a PowerPoint stretch crop goes
  const setCrop = (patch: Partial<ImageElement>) =>
    editor.updateElements([el!.id], { ...patch, stretch: undefined })

  const beginPanCrop = (e: PointerEvent) => {
    if (!el || !crop) return
    e.stopPropagation()
    const startX = el.cropX
    const startY = el.cropY
    const overflowX = crop.imgW - el.width
    const overflowY = crop.imgH - el.height
    startDrag(e, {
      onMove: (dx, dy) => {
        const pdx = (el.flipH ? -dx : dx) / editor.zoom
        const pdy = (el.flipV ? -dy : dy) / editor.zoom
        setCrop({
          cropX: overflowX > 0 ? clamp(startX - pdx / overflowX, 0, 1) : 0.5,
          cropY: overflowY > 0 ? clamp(startY - pdy / overflowY, 0, 1) : 0.5,
        })
      },
    })
  }

  // Cancel puts the crop back as it was, with no undo step
  const cancel = () => editor.stopCrop(true)
  const done = () => editor.stopCrop()
</script>

{#if el && place && crop}
  {@const { zoom, pan } = editor}
  {@const box = `left:${pan.x + place.x * zoom}px;top:${pan.y + place.y * zoom}px;width:${place.width * zoom}px;height:${place.height * zoom}px`}
  {@const rotate = place.rotation ? `rotate(${place.rotation}deg)` : undefined}
  <!-- ghost of the full image (the part cropped away) -->
  <div
    style="position:absolute;{box}"
    style:transform={rotate}
    style:pointer-events="none"
    style:z-index="5"
  >
    <img
      src={el.src}
      alt=""
      style:position="absolute"
      style:left="{crop.left * zoom}px"
      style:top="{crop.top * zoom}px"
      style:width="{crop.imgW * zoom}px"
      style:height="{crop.imgH * zoom}px"
      style:max-width="none"
      style:opacity="0.35"
      style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
    />
  </div>

  <!-- interactive crop frame -->
  <div
    role="presentation"
    class="artboard-crop-frame"
    style="position:absolute;{box}"
    style:transform={rotate}
    style:cursor="move"
    style:z-index="6"
    onpointerdown={beginPanCrop}
    ondblclick={done}
  ></div>

  <!-- controls -->
  <div
    role="toolbar"
    tabindex="-1"
    class="artboard-crop-controls"
    style:position="absolute"
    style:left="{pan.x + (place.x + place.width / 2) * zoom}px"
    style:top="{pan.y + place.y * zoom - 52}px"
    style:transform="translateX(-50%)"
    style:z-index="7"
    onpointerdown={(e) => e.stopPropagation()}
  >
    <input
      class="artboard-range"
      type="range"
      min="1"
      max="3"
      step="0.01"
      value={el.cropScale}
      oninput={(e) => setCrop({ cropScale: parseFloat(e.currentTarget.value) })}
      title={t('Zoom')}
      aria-label={t('Zoom')}
      data-command="canvas.crop.Zoom"
    />
    <button
      type="button"
      class="artboard-btn-ghost"
      data-command="canvas.crop.Cancel"
      onclick={cancel}>{t('Cancel')}</button
    >
    <button
      type="button"
      class="artboard-btn-primary"
      data-command="canvas.crop.Done"
      onclick={done}>{t('Done')}</button
    >
  </div>
{/if}
