<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let {
    trigger,
    children,
    align = 'start',
    width,
  }: {
    /** the button; gets whether the popover is open */
    trigger: Snippet<[boolean]>
    /** the panel; gets a function that closes it */
    children: Snippet<[() => void]>
    align?: 'start' | 'end' | 'center'
    width?: number
  } = $props()

  let open = $state(false)
  let anchor = $state<HTMLElement>()
  let panel = $state<HTMLElement>()
  let pos = $state({ left: 0, top: 0 })

  const close = () => (open = false)

  // place under the trigger (above when there is no room), kept inside the window
  $effect(() => {
    if (!open || !anchor || !panel) return
    const place = () => {
      // the wrapper is display:contents (no box of its own) — measure the trigger
      const a = (anchor!.firstElementChild ?? anchor!).getBoundingClientRect()
      const p = panel!.getBoundingClientRect()
      const pw = width ?? p.width
      let left =
        align === 'end' ? a.right - pw : align === 'center' ? a.left + a.width / 2 - pw / 2 : a.left
      left = Math.max(8, Math.min(left, window.innerWidth - pw - 8))
      let top = a.bottom + 8
      if (top + p.height > window.innerHeight - 8) top = Math.max(8, a.top - p.height - 8)
      pos = { left, top }
    }
    place()
    // content loaded on first use (LazyPart) arrives after the panel opened empty: place it
    // again once, with its size
    const node = panel
    const filled =
      node.childElementCount || typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            if (!node.childElementCount) return
            filled?.disconnect()
            place()
          })
    filled?.observe(node)
    window.addEventListener('resize', place)
    return () => {
      filled?.disconnect()
      window.removeEventListener('resize', place)
    }
  })

  $effect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      // nested popovers render inside this panel, so their clicks keep it open
      const t = e.target as Node
      if (!panel?.contains(t) && !anchor?.contains(t)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  })
</script>

<!-- the trigger inside is a button: keyboard activation arrives here as a click -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div bind:this={anchor} class="anchor" onclick={() => (open = !open)}>
  {@render trigger(open)}
</div>
{#if open}
  <div
    bind:this={panel}
    class="artboard-pop panel"
    style:left="{pos.left}px"
    style:top="{pos.top}px"
    style:width={width ? `${width}px` : undefined}
  >
    {@render children(close)}
  </div>
{/if}

<style>
  .anchor {
    display: contents;
  }

  /* the suite's menu box (docs/spec/shell.md, UI consistency: Menus); the content brings
     its own padding (a menu list its 4 px) */
  .panel {
    position: fixed;
    z-index: 80;
    border-radius: 8px;
    border: 1px solid var(--ab-border);
    background-color: var(--color-surface);
    box-shadow: var(--ab-shadow-menu);
  }
</style>
