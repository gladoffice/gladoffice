<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { PageInfo } from '@/engine/pdfium/document';
  import { documentStore } from '@/app/stores/documentStore';
  import { cancelRender, enqueueRender, RenderCancelled } from '@/app/render/renderQueue';
  import { renderPageBitmap } from '@/app/render/pageMirror';
  import { nearView } from '@gladoffice/ui/in-view';

  let {
    info,
    revision,
    current,
    selected,
    dropBefore,
    dropAfter,
    onclick,
    ondragstart,
    ondragover,
    ondrop,
  }: {
    info: PageInfo;
    revision: number;
    current: boolean;
    selected: boolean;
    dropBefore: boolean;
    dropAfter: boolean;
    onclick: (event: MouseEvent) => void;
    ondragstart: HTMLAttributes<HTMLDivElement>['ondragstart'];
    ondragover: HTMLAttributes<HTMLDivElement>['ondragover'];
    ondrop: HTMLAttributes<HTMLDivElement>['ondrop'];
  } = $props();
  const THUMB_WIDTH = 120;
  let canvas: HTMLCanvasElement;
  let visible = $state(false);

  $effect(() => {
    if (!visible) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    const key = `thumb:${info.index}:${revision}`;
    const page = info;
    let cancelled = false;
    enqueueRender(key, 2, () => {
      const doc = documentStore.getState().doc;
      if (!doc || doc.isDisposed) return null;
      const width = THUMB_WIDTH * Math.min(2, window.devicePixelRatio || 1);
      return renderPageBitmap(doc, page.index, width / Math.max(1, page.width));
    })
      .then((bmp) => {
        if (cancelled || !bmp) return;
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        canvas.getContext('2d')?.putImageData(new ImageData(bmp.data, bmp.width, bmp.height), 0, 0);
      })
      .catch((e: unknown) => {
        if (!(e instanceof RenderCancelled)) console.error(e);
      });
    return () => {
      cancelled = true;
      cancelRender(key);
    };
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={['page-thumb', dropBefore && 'drop-before', dropAfter && 'drop-after']}
  draggable="true"
  {ondragstart}
  {ondragover}
  {ondrop}
>
  <button
    type="button"
    style:--thumb-width={`${THUMB_WIDTH}px`}
    style:--height-ratio={info.height / info.width}
    {onclick}
    data-testid={`thumb-${info.index}`}
    data-selected={selected || undefined}
    aria-current={current ? 'page' : undefined}
    class={['thumb', selected ? 'selected' : current && 'current']}
  >
    <canvas
      bind:this={canvas}
      {@attach (element) => {
        // The panel scrolls on its own: measure the margin from it, not from the window.
        return nearView((value) => (visible = value), {
          root: element.closest('[data-testid="pages-panel"]'),
          rootMargin: '300px 0px',
        })(element);
      }}
      class="canvas"
      style:max-width="100%"
      style:height="auto"
      style:aspect-ratio={`${info.width} / ${info.height}`}
    ></canvas>
    <span class="label">{info.label ?? info.index + 1}</span>
  </button>
</div>

<style>
  .page-thumb {
    position: relative;
    container-type: inline-size;
  }

  .drop-before::before {
    content: '';
    position: absolute;
    top: -0.25rem;
    right: 0.5rem;
    left: 0.5rem;
    height: 0.125rem;
    background-color: var(--accent);
  }

  .drop-after::after {
    content: '';
    position: absolute;
    right: 0.5rem;
    bottom: -0.25rem;
    left: 0.5rem;
    height: 0.125rem;
    background-color: var(--accent);
  }

  .thumb {
    display: flex;
    width: 100%;
    flex-direction: column;
    align-items: center;
    --gap: 0.25rem;
    --pad: 0.375rem;
    gap: var(--gap);
    font-size: 11px;
    content-visibility: auto;
    /* Reserve the scaled canvas and one label line even before the first scroll. */
    contain-intrinsic-height: calc(
      min(var(--thumb-width), 100cqi - 2 * var(--pad)) * var(--height-ratio) + var(--gap) + 1lh
    );
    border-radius: 0.25rem;
    padding: var(--pad);
  }

  .selected {
    background-color: var(--accent-soft);
  }

  .current {
    background-color: var(--border);
  }

  @media (hover: hover) {
    .thumb:not(.selected, .current):hover {
      background-color: var(--border);
    }
  }

  .canvas {
    width: var(--thumb-width);
    background-color: var(--surface);
    box-shadow:
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .selected .canvas {
    box-shadow:
      0 0 0 2px var(--accent),
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .current .canvas {
    box-shadow:
      0 0 0 2px var(--text-tertiary),
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .label {
    color: var(--text-secondary);
  }
</style>
