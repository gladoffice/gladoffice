<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { PageInfo } from '@/engine/pdfium/document';
  import { renderThumbnail } from '@/engine/pdfium/render';
  import { documentStore } from '@/app/stores/documentStore';
  import { cancelRender, enqueueRender, RenderCancelled } from '@/app/render/renderQueue';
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
    const key = `thumb:${info.index}:${revision}`;
    const page = info;
    if (!visible) {
      cancelRender(key);
      // Far from the screen: release the bitmap; CSS keeps the box at the page's size.
      if (canvas.width) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }
    let cancelled = false;
    enqueueRender(key, 2, () => {
      const doc = documentStore.getState().doc;
      if (!doc || doc.isDisposed) return null;
      return renderThumbnail(
        doc,
        page.index,
        THUMB_WIDTH * Math.min(2, window.devicePixelRatio || 1),
      );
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
    {onclick}
    data-testid={`thumb-${info.index}`}
    data-selected={selected || undefined}
    aria-current={current ? 'page' : undefined}
    class={['button', selected ? 'selected' : current ? 'current' : 'not-current']}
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
      class={[
        'canvas',
        (selected || current) && 'canvas-on',
        selected ? 'canvas-selected' : current ? 'canvas-current' : '',
      ]}
      style:width={`${THUMB_WIDTH}px`}
      style:max-width="100%"
      style:height="auto"
      style:aspect-ratio={`${info.width} / ${info.height}`}
    ></canvas>
    <span class="text">{info.label ?? info.index + 1}</span>
  </button>
</div>

<style>
  .page-thumb {
    position: relative;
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

  .button {
    display: flex;
    width: 100%;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    padding: 0.375rem;
    outline-style: none;
  }

  .button:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }

  .selected {
    background-color: var(--accent-soft);
  }

  .current {
    background-color: var(--border);
  }

  @media (hover: hover) {
    .not-current:hover {
      background-color: var(--border);
    }
  }

  .canvas {
    background-color: var(--surface);
    box-shadow:
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .canvas-on {
    box-shadow: 0 0 0 2px currentcolor;
  }

  .text {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .canvas.canvas-on {
    box-shadow:
      0 0 0 2px currentcolor,
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .canvas.canvas-on.canvas-selected {
    box-shadow:
      0 0 0 2px var(--accent),
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .canvas.canvas-on.canvas-current {
    box-shadow:
      0 0 0 2px var(--text-tertiary),
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }
</style>
