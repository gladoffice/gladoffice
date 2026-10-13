<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { i18next } from '@/app/i18n';
  import { clampSidebarWidth, sidebarBounds } from '@/app/preferences/view-preferences';
  let { lang, width, onResize }: { lang: string; width: number; onResize(width: number): void } =
    $props();
  const t = $derived(i18next.getFixedT(lang));
  let viewport = $state(window.innerWidth);
  const bounds = $derived(sidebarBounds(viewport));
  let divider: HTMLDivElement;
  let drag: { id: number; x: number; width: number; direction: number } | null = null;
  const direction = () => (getComputedStyle(divider).direction === 'rtl' ? -1 : 1);
  const resize = (next: number) => onResize(clampSidebarWidth(next, viewport));
  function finish(cancel: boolean): void {
    const current = drag;
    if (!current) return;
    drag = null;
    if (cancel) resize(current.width);
    if (divider?.hasPointerCapture?.(current.id)) divider.releasePointerCapture(current.id);
  }
  $effect(() => {
    const update = () => {
      // A frame without layout width (mounted hidden) is not a viewport: clamping
      // to it would overwrite the stored width.
      if (window.innerWidth <= 0) return;
      viewport = window.innerWidth;
      resize(width);
    };
    // once per mount: reading width here must not subscribe again on every change
    untrack(update);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  });
  $effect(() => () => finish(true));
</script>

<!-- A focusable ARIA window splitter is a separator widget with value bounds. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  bind:this={divider}
  role="separator"
  tabindex="0"
  aria-label={t('view.resizeSidebar')}
  aria-orientation="vertical"
  aria-valuemin={bounds.min}
  aria-valuemax={bounds.max}
  aria-valuenow={Math.round(width)}
  onpointerdown={(event) => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    divider.focus();
    drag = { id: event.pointerId, x: event.clientX, width, direction: direction() };
    divider.setPointerCapture(event.pointerId);
  }}
  onpointermove={(event) => {
    if (drag?.id === event.pointerId)
      resize(drag.width + (event.clientX - drag.x) * drag.direction);
  }}
  onpointerup={(event) => {
    if (drag?.id === event.pointerId) finish(false);
  }}
  onpointercancel={() => finish(true)}
  onlostpointercapture={() => finish(true)}
  onkeydown={(event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      resize(event.key === 'Home' ? bounds.min : bounds.max);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      resize(
        width + (event.key === 'ArrowRight' ? 1 : -1) * direction() * (event.shiftKey ? 40 : 10),
      );
    }
  }}
></div>

<style>
  div {
    width: 5px;
    flex-shrink: 0;
    align-self: stretch;
    cursor: col-resize;
    touch-action: none;
    user-select: none;
    background: var(--border);
  }
  div:hover,
  div:focus-visible {
    background: var(--accent);
  }
  div:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
</style>
