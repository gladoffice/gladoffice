<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { ImagePlus } from 'lucide'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pagePlacement } from '../../utils/transform'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { isImagePlaceholder, pickAndFillImage } from './placeholders'
  import { isSlot } from '../../media/slot'

  // roughly the button's screen size plus clearance for the edge handles
  const FITS_INSIDE = { width: 170, height: 90 }
  const GAP_ABOVE = 14

  /**
   * Screen-space "Upload image" button for the selected placeholder: centered on it when
   * there is room, otherwise floating just above it so it never covers the resize handles.
   */
  const id = $derived(
    editor.selection.length === 1 && !editor.croppingId ? editor.selection[0] : null,
  )
  const target = $derived(id ? findElement(editor.page, id) : undefined)
  const place = $derived(id && isImagePlaceholder(target) ? pagePlacement(editor.page, id) : null)
  /** a video slot takes a video (docs/spec/video.md, 11, Slots) */
  const label = $derived(
    isSlot(target) && target.slot === 'video' ? t('Upload video') : t('Upload image'),
  )
  const button = $derived.by(() => {
    if (!place) return null
    const { zoom, pan } = editor
    const cx = pan.x + (place.x + place.width / 2) * zoom
    const cy = pan.y + (place.y + place.height / 2) * zoom
    const w = place.width * zoom
    const h = place.height * zoom
    if (w >= FITS_INSIDE.width && h >= FITS_INSIDE.height) return { left: cx, top: cy }
    // half-height of the rotated frame's bounding box
    const rad = (place.rotation * Math.PI) / 180
    const halfH = (Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))) / 2
    return { left: cx, top: cy - halfH - GAP_ABOVE, transform: 'translate(-50%, -100%)' }
  })
</script>

{#if id && button}
  <button
    type="button"
    class="artboard-placeholder-upload"
    title={label}
    style:left="{button.left}px"
    style:top="{button.top}px"
    style:transform={button.transform}
    onpointerdown={(e) => e.stopPropagation()}
    ondblclick={(e) => e.stopPropagation()}
    onclick={() => void pickAndFillImage(id)}
  >
    <Icon icon={ImagePlus} size={15} />
    {label}
  </button>
{/if}
