<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { PageInfo } from '@/engine/pdfium/document';
  import { renderThumbnail } from '@/engine/pdfium/render';
  import { useDocumentStore } from '@/app/stores/documentStore';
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
      const doc = useDocumentStore.getState().doc;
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
  class={[
    'relative',
    dropBefore &&
      'before:absolute before:-top-1 before:left-2 before:right-2 before:h-0.5 before:bg-blue-600',
    dropAfter &&
      'after:absolute after:-bottom-1 after:left-2 after:right-2 after:h-0.5 after:bg-blue-600',
  ]}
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
    class={[
      'flex w-full flex-col items-center gap-1 rounded p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
      selected ? 'bg-blue-100' : current ? 'bg-slate-200' : 'hover:bg-slate-200',
    ]}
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
        'bg-white shadow',
        (selected || current) && 'ring-2',
        selected ? 'ring-blue-500' : current ? 'ring-slate-400' : '',
      ]}
      style:width={`${THUMB_WIDTH}px`}
      style:max-width="100%"
      style:height="auto"
      style:aspect-ratio={`${info.width} / ${info.height}`}
    ></canvas>
    <span class="text-[11px] text-slate-600">{info.label ?? info.index + 1}</span>
  </button>
</div>
