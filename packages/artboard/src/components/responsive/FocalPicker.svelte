<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * Set focal point (editors.md, Auto layout and breakpoints): over the picture being set,
   * a click marks where its subject is; the crop pan keeps that point in view in every
   * crop. Esc cancels. Its current focal point shows as a ring.
   */
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { pagePlacement } from '../../utils/transform'
  import { t } from '../../i18n'
  import { setFocalPoint } from './actions'
  import { preview } from './preview.svelte'

  const id = $derived(preview.focalPick)
  const shown = $derived(preview.layout?.page ?? editor.page)
  const place = $derived(id ? pagePlacement(shown, id) : null)
  const img = $derived(id ? findElement(shown, id) : undefined)

  $effect(() => {
    if (!id) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      preview.focalPick = null
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const pick = (e: PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    if (id) setFocalPoint(id, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
    preview.focalPick = null
  }
</script>

{#if place && img?.type === 'image'}
  <div
    class="artboard-focal-picker"
    role="button"
    tabindex="-1"
    data-focal-picker
    title={t('Click the picture where its subject is')}
    aria-label={t('Click the picture where its subject is')}
    style:left="{place.x}px"
    style:top="{place.y}px"
    style:width="{place.width}px"
    style:height="{place.height}px"
    style:outline-width="{2 / editor.zoom}px"
    onpointerdown={pick}
  >
    <span
      class="artboard-focal-ring"
      style:left="{img.cropX * 100}%"
      style:top="{img.cropY * 100}%"
      style:width="{20 / editor.zoom}px"
      style:height="{20 / editor.zoom}px"
      style:border-width="{2 / editor.zoom}px"
    ></span>
  </div>
{/if}

<style>
  .artboard-focal-picker {
    position: absolute;
    cursor: crosshair;
    outline-style: dashed;
    outline-color: var(--color-brand-500);
    z-index: 3;
  }
  .artboard-focal-ring {
    position: absolute;
    translate: -50% -50%;
    border-style: solid;
    border-color: var(--color-brand-500);
    border-radius: 50%;
    box-shadow: 0 0 0 1px var(--color-surface);
    pointer-events: none;
  }
</style>
