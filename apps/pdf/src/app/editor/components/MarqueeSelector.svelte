<!-- SPDX-License-Identifier: MIT -->
<script lang="ts">
  // Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
  // Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
  import type { EditorStore } from '@/engine/text/store/EditorStore';

  interface MarqueeSelectorProps {
    store: EditorStore;
  }

  interface MarqueeRect {
    left: number;
    top: number;
    width: number;
    height: number;
  }

  // Ctrl+Shift+drag a rectangle on the page stack. Lets the user override
  // line/paragraph auto-grouping when it gets the structure wrong.
  let { store }: MarqueeSelectorProps = $props();
  let rect = $state<MarqueeRect | null>(null);
  let start: { x: number; y: number } | null = null;

  $effect(() => {
    const selection = store.selection;
    function onPointerDown(e: PointerEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      if (!e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-testid="page-stage"]')) return;
      e.preventDefault();
      start = { x: e.clientX, y: e.clientY };
      rect = { left: e.clientX, top: e.clientY, width: 0, height: 0 };
    }
    function onPointerMove(e: PointerEvent) {
      const origin = start;
      if (!origin) return;
      const left = Math.min(origin.x, e.clientX);
      const top = Math.min(origin.y, e.clientY);
      const width = Math.abs(e.clientX - origin.x);
      const height = Math.abs(e.clientY - origin.y);
      rect = { left, top, width, height };
    }
    function onPointerUp() {
      const r = rect;
      const origin = start;
      start = null;
      rect = null;
      if (!origin || !r) return;
      if (r.width < 3 && r.height < 3) return;
      const hits = collectRunsInRect(r);
      // A rectangle that caught nothing leaves the selection alone rather than
      // silently wiping it.
      if (hits.length === 0) return;
      // Seam for an extending rectangle-select. No modifier is bound to it:
      // the marquee already claims Ctrl/Cmd+Shift and both Ctrl-click and
      // Shift-click already mean extend, so the gesture needs a UX decision.
      const additive = false;
      selection.selectMany(hits, additive);
    }
    // Pointer events cover mouse, pen and touch with one code path.
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  });

  function collectRunsInRect(rect: MarqueeRect): string[] {
    const right = rect.left + rect.width;
    const bottom = rect.top + rect.height;
    const ids: string[] = [];
    const runs = document.querySelectorAll<HTMLElement>('[data-testid^="pdf-editor-run-"]');
    for (const el of runs) {
      const id = el.dataset.testid?.replace(/^pdf-editor-run-/, '');
      if (!id) continue;
      const b = el.getBoundingClientRect();
      const intersects =
        b.right >= rect.left && b.left <= right && b.bottom >= rect.top && b.top <= bottom;
      if (intersects) ids.push(id);
    }
    return ids;
  }
</script>

{#if rect}
  <div
    data-testid="pdf-editor-marquee"
    style:position="fixed"
    style:left={`${rect.left}px`}
    style:top={`${rect.top}px`}
    style:width={`${rect.width}px`}
    style:height={`${rect.height}px`}
    style:border-width="1px"
    style:border-style="dashed"
    style:border-color="var(--c-primary)"
    style:background-color="color-mix(in srgb, var(--c-primary) 8%, transparent)"
    style:pointer-events="none"
    style:z-index={300}
  ></div>
{/if}
