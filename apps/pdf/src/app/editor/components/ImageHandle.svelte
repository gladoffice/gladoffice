<!-- SPDX-License-Identifier: MIT -->
<script lang="ts">
  // Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
  // Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
  import type { ImageObjectSnapshot, PageRect } from '@/engine/text/types';
  import type { DisplayTransform } from '@/engine/text/model/DisplayTransform';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import { openImageTools } from '@/app/editor/open-image-tools';
  import { linkHost } from '@/app/editor/link-host';
  import { t } from '@/web-svelte/reactive';

  interface ImageHandleProps {
    image: ImageObjectSnapshot;
    pageHeight: number;
    /** Raw-PDF -> display (CropBox/rotation) transform. */
    transform: DisplayTransform;
    scale: number;
    selected: boolean;
    onSelect: () => void;
    onTransformCommit: (next: PageRect) => void;
  }
  let {
    image,
    pageHeight,
    transform,
    scale,
    selected,
    onSelect,
    onTransformCommit,
  }: ImageHandleProps = $props();
  let hovered = $state(false);
  let imageMenu: ActionMenu;
  let preview = $state<PageRect | null>(null);
  let gesture: { id: number; x: number; y: number; corner: string; parent: DOMRect } | null = null;
  const locked = $derived(image.locked === true);
  const dragging = $derived.by(() => preview !== null && !gesture?.corner);
  // Map all four raw-PDF corners through the CropBox/rotation transform.
  const corners = $derived([
    transform.apply(image.bounds.x, image.bounds.y),
    transform.apply(image.bounds.x + image.bounds.width, image.bounds.y),
    transform.apply(image.bounds.x, image.bounds.y + image.bounds.height),
    transform.apply(image.bounds.x + image.bounds.width, image.bounds.y + image.bounds.height),
  ]);
  const left = $derived(Math.min(...corners.map((c) => c.x)) * scale);
  const top = $derived((pageHeight - Math.max(...corners.map((c) => c.y))) * scale);
  const imageWidth = $derived(Math.max(...corners.map((c) => c.x)) * scale - left);
  const imageHeight = $derived((pageHeight - Math.min(...corners.map((c) => c.y))) * scale - top);
  // Keep small images selectable without treating the padded hit area as content.
  const width = $derived(Math.max(8, imageWidth));
  const height = $derived(Math.max(8, imageHeight));

  function cssToPdfBounds(x: number, y: number, w: number, h: number): PageRect {
    const raw = [
      transform.invert(x / scale, pageHeight - (y + h) / scale),
      transform.invert((x + w) / scale, pageHeight - (y + h) / scale),
      transform.invert(x / scale, pageHeight - y / scale),
      transform.invert((x + w) / scale, pageHeight - y / scale),
    ];
    const maxX = Math.max(...raw.map((c) => c.x));
    const maxY = Math.max(...raw.map((c) => c.y));
    // Anchor the clamped extent at the far corner, as in the original transform.
    const nextWidth = Math.max(1, maxX - Math.min(...raw.map((c) => c.x)));
    const nextHeight = Math.max(1, maxY - Math.min(...raw.map((c) => c.y)));
    return { x: maxX - nextWidth, y: maxY - nextHeight, width: nextWidth, height: nextHeight };
  }

  function start(e: PointerEvent & { currentTarget: HTMLDivElement }) {
    // Locked presses and Ctrl/Cmd+Shift marquee gestures belong to the stage.
    if (locked || ((e.ctrlKey || e.metaKey) && e.shiftKey)) return;
    e.stopPropagation();
    onSelect();
    if (e.button !== 0) return;
    e.preventDefault();
    gesture = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      corner: (e.target as HTMLElement).dataset.corner ?? '',
      parent: e.currentTarget.parentElement!.getBoundingClientRect(),
    };
    preview = { x: left, y: top, width, height };
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect();
  }

  function move(e: PointerEvent) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const { corner } = gesture;
    const { width: pw, height: ph } = gesture.parent;
    const dx = e.clientX - gesture.x,
      dy = e.clientY - gesture.y;
    if (!corner) {
      preview = {
        x: Math.max(0, Math.min(pw - width, left + dx)),
        y: Math.max(0, Math.min(ph - height, top + dy)),
        width,
        height,
      };
      return;
    }
    const west = corner.includes('w'),
      north = corner.includes('n');
    const w = Math.max(8, Math.min(west ? left + width : pw - left, width + (west ? -dx : dx)));
    const h = Math.max(8, Math.min(north ? top + height : ph - top, height + (north ? -dy : dy)));
    preview = {
      x: west ? left + width - w : left,
      y: north ? top + height - h : top,
      width: w,
      height: h,
    };
  }

  function finish(e: PointerEvent & { currentTarget: HTMLDivElement }, commit: boolean) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const corner = gesture.corner,
      nextBox = preview!;
    gesture = null;
    preview = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    if (!commit || locked) return;
    let next: PageRect;
    if (corner) {
      const dw = nextBox.width - width,
        dh = nextBox.height - height;
      // Only this gesture's resize delta changes the document, never hit padding.
      if (dw === 0 && dh === 0) return;
      next = cssToPdfBounds(nextBox.x, nextBox.y, imageWidth + dw, imageHeight + dh);
    } else {
      const delta = transform.invertVector((nextBox.x - left) / scale, -(nextBox.y - top) / scale);
      next = { ...image.bounds, x: image.bounds.x + delta.x, y: image.bounds.y + delta.y };
    }
    const changed = (['x', 'y', 'width', 'height'] as const).some(
      (key) => Math.abs(next[key] - image.bounds[key]) > 0.01,
    );
    if (changed) onTransformCommit(next);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
  {@attach (element) => () => {
    if (gesture) element.releasePointerCapture(gesture.id);
    gesture = null;
  }}
  data-testid={`pdf-editor-image-${image.id}`}
  data-locked={locked ? 'true' : undefined}
  onpointerdown={start}
  onpointermove={move}
  onpointerup={(e) => finish(e, true)}
  onpointercancel={(e) => finish(e, false)}
  onlostpointercapture={(e) => finish(e, false)}
  oncontextmenu={(event) => {
    if (locked) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect();
    const at = { x: event.clientX, y: event.clientY };
    if (event.buttons)
      window.addEventListener('pointerup', () => setTimeout(() => imageMenu?.open(at)), {
        once: true,
      });
    else imageMenu.open(at);
  }}
  onclick={(e) => {
    e.stopPropagation();
    if (!locked) onSelect();
  }}
  onmouseenter={() => (hovered = true)}
  onmouseleave={() => (hovered = false)}
  style:left={`${preview?.x ?? left}px`}
  style:top={`${preview?.y ?? top}px`}
  style:width={`${preview?.width ?? width}px`}
  style:height={`${preview?.height ?? height}px`}
  style:outline={selected
    ? '1px solid var(--c-primary)'
    : hovered || dragging
      ? '1px dashed color-mix(in srgb, var(--c-text-subtle) 45%, transparent)'
      : 'none'}
  style:background-color={selected || dragging
    ? 'color-mix(in srgb, var(--c-primary) 8%, transparent)'
    : 'transparent'}
  style:cursor={locked ? 'default' : 'move'}
  style="position:absolute;pointer-events:auto;touch-action:none"
>
  {#if !locked && (selected || hovered)}
    {#each ['se', 'sw', 'ne', 'nw'] as corner (corner)}
      <div
        data-corner={corner}
        style="position:absolute;width:20px;height:20px"
        style:cursor={`${corner}-resize`}
        style:left={corner.includes('w') ? '-10px' : 'calc(100% - 10px)'}
        style:top={corner.includes('n') ? '-10px' : 'calc(100% - 10px)'}
      ></div>
    {/each}
  {/if}
</div>
<ActionMenu
  bind:this={imageMenu}
  entries={[
    {
      label: t('imageTools.cutout'),
      command: 'image-menu.cutout',
      onSelect: () => {
        openImageTools('cutout');
      },
    },
    {
      label: t('imageTools.edit'),
      command: 'image-menu.edit',
      onSelect: () => {
        openImageTools('edit');
      },
    },
    // a linked tab (docs/spec/image-editor.md, Linked tab)
    ...(linkHost.openLinked
      ? [
          {
            label: t('imageTools.editInTab'),
            command: 'image-menu.editInTab',
            onSelect: () => void openImageTools('tab'),
          },
        ]
      : []),
  ]}
/>
