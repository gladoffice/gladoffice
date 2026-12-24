<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The drawing (docs/spec/viewers.md, CAD drawing › View): every layer as SVG on the
   * chosen ground, fitted to the tab; the wheel and a pinch zoom about the pointer, a drag
   * and the arrow keys pan, `0` fits. Unticked layers are hidden in place, without drawing again.
   */
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { GROUNDS, hex } from './colors'
  import { FONT_FAMILY, svgLayers } from './svg'
  import { text } from './i18n'
  import type { CadController } from './controller.svelte'
  import type { CadUi } from './viewer.svelte'

  let { ui, view }: { ui: CadUi; view: CadController } = $props()

  // drawn again only when the ground changes; layers are shown and hidden in place
  const layers = $derived(svgLayers(view.drawing, { ground: view.ground, all: true }))
  let host: HTMLDivElement | undefined = $state()

  $effect(() => {
    void layers
    if (!host) return
    for (const group of host.querySelectorAll<SVGGElement>('g[data-layer]')) {
      const shown = view.visible[Number(group.dataset.layer)]
      if (shown) group.removeAttribute('display')
      else group.setAttribute('display', 'none')
    }
  })

  $effect(() => {
    if (!host || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) view.resize(entry.contentRect.width, entry.contentRect.height)
    })
    observer.observe(host)
    return () => observer.disconnect()
  })

  const local = (event: { clientX: number; clientY: number }): [number, number] => {
    const box = host!.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top]
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1
    // a pinch on a touchpad arrives as a wheel with Ctrl, in smaller steps
    const speed = event.ctrlKey ? 0.01 : 0.002
    view.zoomBy(Math.exp(-event.deltaY * unit * speed), ...local(event))
  }

  /** the pointers down: one drags, two pinch */
  const pointers = new Map<number, [number, number]>()
  const spread = () => {
    const [a, b] = [...pointers.values()]
    return a && b
      ? { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }
      : null
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return
    host?.setPointerCapture?.(event.pointerId)
    pointers.set(event.pointerId, local(event))
  }

  function onPointerMove(event: PointerEvent) {
    const last = pointers.get(event.pointerId)
    if (!last) return
    const before = spread()
    const now = local(event)
    pointers.set(event.pointerId, now)
    const after = spread()
    if (before && after) {
      view.panBy(after.x - before.x, after.y - before.y)
      if (before.d > 0) view.zoomBy(after.d / before.d, after.x, after.y)
    } else if (pointers.size === 1) view.panBy(now[0] - last[0], now[1] - last[1])
  }

  function onPointerUp(event: PointerEvent) {
    pointers.delete(event.pointerId)
  }

  /** how far an arrow key moves the view, in px */
  const PAN_STEP = 40

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === '0' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      view.fit()
    }
    const way = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
      event.key
    ]
    if (!way || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    view.panBy(way[0]! * PAN_STEP, way[1]! * PAN_STEP)
  }
</script>

<!-- an interactive canvas: drag, wheel and `0` act on it (as the 3D viewer's) -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  bind:this={host}
  class="cv"
  role="application"
  tabindex="0"
  aria-label={text(ui.strings, ui.lang, 'drawing')}
  data-cad-view
  style:background={hex(GROUNDS[view.ground])}
  onwheel={onWheel}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
  onkeydown={onKeyDown}
>
  <svg width="100%" height="100%" aria-hidden="true">
    <g
      data-cad-transform
      transform="matrix({view.scale} 0 0 {view.scale} {view.x} {view.y})"
      font-family={FONT_FAMILY}
    >
      {@html trustedHtml(layers)}
    </g>
  </svg>
</div>

<style>
  .cv {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;
    cursor: grab;
    outline: none;
  }
  .cv:active {
    cursor: grabbing;
  }
  .cv:focus-visible {
    /* a full-bleed surface: the shared ring, inset (docs/spec/shell.md, UI consistency) */
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .cv svg {
    display: block;
  }
</style>
