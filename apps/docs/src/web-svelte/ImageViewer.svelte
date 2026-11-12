<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import {
    IMAGE_VIEWER_TITLES,
    IMAGE_ZOOM_STEP,
    clampImageScale,
    fitImageScale,
    validImageSize,
    type ImageDimensions,
    type ImageViewerProps,
  } from '../renderer/image-viewer-model'
  let props: ImageViewerProps = $props()
  let root: HTMLDialogElement
  let image = $state<HTMLImageElement>()
  let natural = $state.raw<ImageDimensions | null>(null)
  let scale = $state(1)
  let fit = $state(true)
  let offset = $state({ x: 0, y: 0 })
  let dragging = $state(false)
  let drag: {
    x: number
    y: number
    ox: number
    oy: number
    src: string
    documentKey: unknown
  } | null = null
  let alive = true
  function stopDrag() {
    drag = null
    dragging = false
  }
  function measure(element: HTMLImageElement | undefined) {
    if (!alive || !element || element !== image || !element.complete) return
    const size = { w: element.naturalWidth, h: element.naturalHeight }
    if (!validImageSize(size)) return
    natural = size
    if (fit) fitWindow()
  }
  function fitWindow() {
    if (!alive) return
    fit = true
    const window = root.ownerDocument.defaultView!
    scale = fitImageScale(natural, window.innerWidth, window.innerHeight)
    offset = { x: 0, y: 0 }
  }
  function zoomBy(factor: number) {
    if (!alive || Number.isNaN(factor)) return
    fit = false
    scale = clampImageScale(scale * factor)
  }
  function actualSize() {
    if (!alive) return
    fit = false
    scale = 1
    offset = { x: 0, y: 0 }
  }
  function close() {
    if (alive) props.onClose()
  }
  function save() {
    if (alive) props.onSave?.()
  }
  function startDrag(event: MouseEvent) {
    if (!alive || !natural || event.button !== 0 || event.currentTarget !== image) return
    event.preventDefault()
    drag = {
      x: event.clientX,
      y: event.clientY,
      ox: offset.x,
      oy: offset.y,
      src: props.src,
      documentKey: props.documentKey,
    }
    dragging = true
  }
  $effect(() => {
    void props.src
    void props.documentKey
    const element = image
    untrack(() => {
      stopDrag()
      natural = null
      fit = true
      scale = 1
      offset = { x: 0, y: 0 }
      measure(element)
    })
  })
  onMount(() => {
    const document = root.ownerDocument
    const window = document.defaultView!
    const documentKey = props.documentKey
    const previous = document.activeElement
    const opener = props.returnFocus ?? (previous as HTMLElement | null)
    // a native modal <dialog>: Tab stays inside and the page behind is inert
    root.showModal()
    root.querySelector<HTMLButtonElement>('[data-imgview-close]')?.focus({ preventScroll: true })
    measure(image)
    const keydown = (event: KeyboardEvent) => {
      if (!alive || event.isComposing) return
      if (event.key === 'Escape') close()
      else if (event.key === '+' || event.key === '=') zoomBy(IMAGE_ZOOM_STEP)
      else if (event.key === '-') zoomBy(1 / IMAGE_ZOOM_STEP)
      else if (event.key === '0') actualSize()
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    const wheel = (event: WheelEvent) => {
      if (!alive) return
      event.preventDefault()
      event.stopPropagation()
      zoomBy(Math.exp(-event.deltaY * 0.002))
    }
    const resize = () => {
      if (alive && fit) scale = fitImageScale(natural, window.innerWidth, window.innerHeight)
    }
    const move = (event: MouseEvent) => {
      if (!alive || !drag || drag.src !== props.src || drag.documentKey !== props.documentKey)
        return
      offset = { x: drag.ox + event.clientX - drag.x, y: drag.oy + event.clientY - drag.y }
    }
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('resize', resize)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stopDrag)
    window.addEventListener('blur', stopDrag)
    root.addEventListener('wheel', wheel, { passive: false })
    return () => {
      alive = false
      stopDrag()
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stopDrag)
      window.removeEventListener('blur', stopDrag)
      root.removeEventListener('wheel', wheel)
      const restore =
        documentKey === props.documentKey &&
        opener?.isConnected &&
        (root.contains(document.activeElement) ||
          document.activeElement === document.body ||
          // WebKit hands focus back to the element focused before showModal() as soon as
          // the open viewer leaves the page, before this runs
          (previous !== null && document.activeElement === previous))
      if (root.open) root.close()
      if (restore) opener?.focus({ preventScroll: true })
    }
  })
</script>

{#snippet icon(kind: 'minus' | 'plus' | 'fit' | 'save' | 'close')}
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.3"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if kind === 'minus' || kind === 'plus'}<circle cx="7" cy="7" r="4.5" /><path
        d={kind === 'minus' ? 'M10.5 10.5L14 14M5 7h4' : 'M10.5 10.5L14 14M5 7h4M7 5v4'}
      />
    {:else if kind === 'fit'}<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
    {:else if kind === 'save'}<path d="M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 12.5v1h11v-1" />
    {:else}<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />{/if}
  </svg>
{/snippet}
<!-- svelte-ignore a11y_no_redundant_roles, a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  class="gs-imgview-mask"
  data-testid="docs-image-viewer"
  role="dialog"
  aria-modal="true"
  aria-label={IMAGE_VIEWER_TITLES[props.lang ?? 'en']}
  tabindex="-1"
  bind:this={root}
  onkeydown={(event) => alive && wrapTab(root, event)}
  onclose={() => alive && close()}
  oncancel={(event) => {
    // Escape is the window key handler's; other close requests close the viewer too
    event.preventDefault()
    close()
  }}
  onfocusout={(event) => {
    if (alive && !event.relatedTarget) root.focus({ preventScroll: true })
  }}
  onclick={(event) => {
    if (event.target === root) close()
  }}
>
  <div class="gs-imgview-bar">
    <button
      type="button"
      class="gs-imgview-btn"
      aria-label={props.labels.zoomOut}
      title={props.labels.zoomOut}
      onclick={() => zoomBy(1 / IMAGE_ZOOM_STEP)}>{@render icon('minus')}</button
    >
    <span class="gs-imgview-zoom">{Math.round(scale * 100)}%</span>
    <button
      type="button"
      class="gs-imgview-btn"
      aria-label={props.labels.zoomIn}
      title={props.labels.zoomIn}
      onclick={() => zoomBy(IMAGE_ZOOM_STEP)}>{@render icon('plus')}</button
    >
    <span class="gs-imgview-sep"></span>
    <button
      type="button"
      class="gs-imgview-btn"
      class:active={!fit && scale === 1}
      aria-pressed={!fit && scale === 1}
      aria-label={props.labels.actualSize}
      title={props.labels.actualSize}
      onclick={actualSize}><span class="gs-imgview-11">1:1</span></button
    >
    <button
      type="button"
      class="gs-imgview-btn"
      class:active={fit}
      aria-pressed={fit}
      aria-label={props.labels.fitToWindow}
      title={props.labels.fitToWindow}
      onclick={fitWindow}>{@render icon('fit')}</button
    >
    {#if props.onSave}<span class="gs-imgview-sep"></span><button
        type="button"
        class="gs-imgview-btn"
        aria-label={props.labels.save}
        title={props.labels.save}
        onclick={save}>{@render icon('save')}</button
      >{/if}
    <span class="gs-imgview-sep"></span>
    <button
      type="button"
      class="gs-imgview-btn"
      data-imgview-close=""
      aria-label={props.labels.close}
      title={props.labels.close}
      onclick={close}>{@render icon('close')}</button
    >
  </div>
  {#key props.documentKey}{#key props.src}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <img
        class="gs-imgview-img"
        class:dragging
        src={props.src}
        alt={props.alt ?? ''}
        bind:this={image}
        draggable="false"
        onload={(event) => measure(event.currentTarget as HTMLImageElement)}
        onmousedown={startDrag}
        style:width={natural ? `${natural.w}px` : undefined}
        style:height={natural ? `${natural.h}px` : undefined}
        style:transform={`translate(${offset.x}px, ${offset.y}px) scale(${scale})`}
        style:visibility={natural ? 'visible' : 'hidden'}
      />
    {/key}{/key}
</dialog>
