<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { clampSize, readSize, shownSize, writeSize, type PaneSize } from './paneSize'

  /**
   * A pane's resize handle (docs/spec/editors.md, Resizable panes): a focusable window
   * splitter on the pane's edge with a grip line that is always faintly shown. Drag, the
   * arrow keys or Home/End resize it, a double-click returns to the default, Escape
   * cancels a drag. `axis="x"` sits on a pane's inline-end edge and grows it towards the
   * canvas (right in left-to-right, left in right-to-left); `axis="y"` sits on a pane's
   * top edge and grows it upwards. The size is kept per document kind.
   */
  let {
    pane,
    kind,
    label,
    axis = 'x',
    value = $bindable(),
    max = Infinity,
    ...rest
  }: {
    pane: PaneSize
    kind: string
    label: string
    axis?: 'x' | 'y'
    /** the size chosen (kept per kind); the pane shows `shownSize(pane, value, max)` */
    value: number
    /** the room the window leaves the pane, px (paneSize.ts, rowRoom) */
    max?: number
    [attribute: `data-${string}`]: string | boolean | undefined
  } = $props()

  value = readSize(
    untrack(() => pane),
    untrack(() => kind),
  )
  // a document that changes kind in place (a template of another kind) takes that kind's size
  let readFor = untrack(() => kind)
  $effect.pre(() => {
    if (kind === readFor) return
    readFor = kind
    value = readSize(pane, kind)
  })
  /** the largest size there is room for, and the size shown */
  const top = $derived(Math.max(pane.min, Math.min(pane.max, Math.floor(max))))
  const shown = $derived(shownSize(pane, value, top))

  let handle = $state<HTMLDivElement>()
  /** `size`: the size shown when the drag began; `kept`: the size chosen then (Escape) */
  let drag: { id: number; at: number; size: number; kept: number; dir: number } | null = null
  /** +1 when moving the pointer or pressing the forward key grows the pane */
  const direction = () =>
    axis === 'y' ? -1 : handle && getComputedStyle(handle).direction === 'rtl' ? -1 : 1
  const coordinate = (e: PointerEvent) => (axis === 'y' ? e.clientY : e.clientX)
  const set = (size: number, keep = true) => {
    value = Math.min(clampSize(pane, size), top)
    if (keep) writeSize(pane, kind, value)
  }
  const finish = (cancel: boolean) => {
    if (!drag) return
    if (cancel) value = drag.kept
    else set(value)
    if (handle?.hasPointerCapture?.(drag.id)) handle.releasePointerCapture(drag.id)
    drag = null
  }
  const keys = $derived(axis === 'y' ? ['ArrowDown', 'ArrowUp'] : ['ArrowLeft', 'ArrowRight'])
</script>

<div class="splitter {axis}">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    {...rest}
    bind:this={handle}
    role="separator"
    tabindex="0"
    aria-orientation={axis === 'y' ? 'horizontal' : 'vertical'}
    aria-label={label}
    aria-valuemin={pane.min}
    aria-valuemax={top}
    aria-valuenow={shown}
    class="handle {axis}"
    onpointerdown={(e) => {
      if (e.button !== 0 || drag) return
      e.preventDefault()
      handle?.focus()
      drag = { id: e.pointerId, at: coordinate(e), size: shown, kept: value, dir: direction() }
      handle?.setPointerCapture?.(e.pointerId)
    }}
    onpointermove={(e) => {
      if (drag?.id === e.pointerId) set(drag.size + (coordinate(e) - drag.at) * drag.dir, false)
    }}
    onpointerup={(e) => {
      if (drag?.id === e.pointerId) finish(false)
    }}
    onpointercancel={() => finish(true)}
    ondblclick={() => set(pane.default)}
    onkeydown={(e) => {
      if (e.key === 'Escape' && drag) finish(true)
      else if (keys.includes(e.key)) {
        // y: Up grows; x: towards the canvas grows (direction() flips it right to left)
        const forward = e.key === keys[1] ? 1 : -1
        set(shown + forward * (axis === 'y' ? 1 : direction()) * pane.step)
      } else if (e.key === 'Home' || e.key === 'End') set(e.key === 'Home' ? pane.min : top)
      else return
      e.preventDefault()
      e.stopPropagation()
    }}
  >
    <span aria-hidden="true" class="grip {axis}"></span>
  </div>
</div>

<style>
  .splitter {
    position: relative;
    flex-shrink: 0;
  }

  .splitter.x {
    width: 0;
  }

  .splitter.y {
    height: 0;
  }

  .handle {
    position: absolute;
    z-index: 10;
    touch-action: none;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    outline-style: none;
  }

  .handle.x {
    inset-block: 0;
    left: -0.25rem;
    width: 0.5rem;
    cursor: col-resize;
  }

  .handle.y {
    inset-inline: 0;
    top: -0.25rem;
    height: 0.5rem;
    cursor: row-resize;
  }

  .grip {
    pointer-events: none;
    position: absolute;
    top: 50%;
    left: 50%;
    translate: -50% -50%;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-300);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .grip.x {
    height: 2rem;
    width: 0.125rem;
  }

  .grip.y {
    height: 0.125rem;
    width: 2rem;
  }

  /* keyboard focus outranks hover */
  @media (hover: hover) {
    .handle:hover {
      background-color: color-mix(in oklab, var(--color-brand-300) 60%, transparent);
    }

    .handle:hover .grip {
      background-color: var(--color-brand-600);
    }
  }

  .handle:focus-visible {
    background-color: color-mix(in oklab, var(--color-brand-500) 60%, transparent);
  }

  .handle:focus-visible .grip {
    background-color: var(--color-on-brand);
  }
</style>
