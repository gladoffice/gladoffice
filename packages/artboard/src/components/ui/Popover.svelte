<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { escapeIsInner, onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { placePopover, type PopoverPlace } from './popover-place'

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
  let pos = $state<PopoverPlace>({ left: 0, top: 0 })

  const close = () => (open = false)

  // under the trigger, above it when only that side has room, else scrolling inside on the
  // roomier side: always inside the window and never over its own trigger (popover-place.ts)
  $effect(() => {
    if (!open || !anchor || !panel) return
    const place = () => {
      // the wrapper is display:contents (no box of its own) — measure the trigger
      const a = (anchor!.firstElementChild ?? anchor!).getBoundingClientRect()
      const p = panel!.getBoundingClientRect()
      // the natural height, also while a cap makes it scroll
      const height = panel!.scrollHeight + panel!.offsetHeight - panel!.clientHeight || p.height
      pos = placePopover(
        a,
        { width: width ?? p.width, height },
        { width: window.innerWidth, height: window.innerHeight },
        align,
      )
    }
    place()
    // place it again whenever its size changes: content loaded on first use (LazyPart)
    // arrives after the panel opened empty, and a tab inside may make it taller
    const node = panel
    const resized =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            if (node.childElementCount) place()
          })
    resized?.observe(node)
    window.addEventListener('resize', place)
    return () => {
      resized?.disconnect()
      window.removeEventListener('resize', place)
    }
  })

  // the trigger says it opens a popup, and whether it is open (command search leaves such a
  // trigger out of Run: its click only opens what holds the choices, command-search.md)
  $effect(() => {
    const trigger = anchor?.firstElementChild
    if (!trigger) return
    trigger.setAttribute('aria-haspopup', 'true')
    trigger.setAttribute('aria-expanded', String(open))
  })
  $effect(() => {
    if (!open) return
    // nested popovers render inside this panel, so their clicks keep it open
    const offPress = onPressOutside(
      () => [panel, anchor],
      () => close(),
    )
    const onKey = (e: KeyboardEvent) => {
      // Escape in a Select's open list closes the list first (the next one the popover), and
      // in a number field drops what was typed
      if (e.key === 'Escape' && !isComposing(e) && !escapeIsInner(e)) {
        e.stopPropagation()
        // the focus goes back to the trigger, not to the page, when it was inside the panel
        // (docs/spec/accessibility.md, Keyboard › Escape)
        const inside = !!panel?.contains(document.activeElement)
        close()
        if (inside) (anchor?.firstElementChild as HTMLElement | null)?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      offPress()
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
    style:max-height={pos.maxHeight === undefined ? undefined : `${pos.maxHeight}px`}
    style:overflow-y={pos.maxHeight === undefined ? undefined : 'auto'}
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
