<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { htmlDir, htmlLang, type Lang } from '@gladoffice/i18n';
  import type { ImageToolsSession, ImageToolEdit } from '@/app/editor/image-tools-session';
  import type { PixelCrop } from '@/app/editor/image-tools-pixels';
  import type { ImagePixels } from '@/engine/text/util/imagePixels';

  interface Labels {
    title: string;
    cropHint: string;
    preview: string;
    cropSelection: string;
    topLeft: string;
    topRight: string;
    bottomLeft: string;
    bottomRight: string;
    tolerance: string;
    opacityValue: string;
    unavailable: string;
    apply: string;
    cancel: string;
  }
  let {
    session,
    mode,
    labels,
    lang,
    onClose,
    returnFocus,
  }: {
    session: ImageToolsSession;
    mode: 'crop' | 'cutout' | 'opacity';
    labels: Labels;
    lang: Lang;
    onClose: () => void;
    returnFocus?: HTMLElement | null;
  } = $props();
  const owner = $derived(session);
  let source = $state.raw<ImagePixels | null>(null);
  let crop = $state<PixelCrop>({ x: 0, y: 0, width: 1, height: 1 });
  let value = $state(untrack(() => (mode === 'opacity' ? 100 : 20)));
  let failed = $state(false);
  let dialog: HTMLDivElement;
  let preview = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'move';
  let drag: {
    handle: Handle;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    crop: PixelCrop;
  } | null = null;
  const edit = $derived<ImageToolEdit>(
    mode === 'crop' ? { kind: 'crop', rect: { ...crop } } : { kind: mode, value },
  );
  const pixels = $derived(source ? (mode === 'crop' ? source : owner.preview(edit)) : null);
  const handles = $derived([
    { id: 'nw' as const, label: labels.topLeft },
    { id: 'ne' as const, label: labels.topRight },
    { id: 'sw' as const, label: labels.bottomLeft },
    { id: 'se' as const, label: labels.bottomRight },
  ]);

  $effect(() => {
    const captured = owner;
    let live = true;
    source = null;
    failed = false;
    void captured.load().then(async (loaded) => {
      if (!live) return;
      source = loaded;
      failed = !loaded;
      if (loaded) crop = { x: 0, y: 0, width: loaded.width, height: loaded.height };
      await tick();
      if (live && dialog?.ownerDocument.activeElement === dialog) focusables()[0]?.focus();
    });
    return () => {
      live = false;
      captured.dispose();
    };
  });
  $effect(() => {
    const image = pixels;
    if (!image || !canvas) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas
      .getContext('2d')
      ?.putImageData(
        new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height),
        0,
        0,
      );
  });

  function focusables() {
    return [...dialog.querySelectorAll<HTMLElement>('button, input')].filter(
      (element) => !element.matches(':disabled'),
    );
  }
  onMount(() => {
    const document = dialog.ownerDocument;
    const opener = returnFocus ?? (document.activeElement as HTMLElement | null);
    dialog.focus({ preventScroll: true });
    return () => {
      if (
        opener?.isConnected &&
        (dialog.contains(document.activeElement) || document.activeElement === document.body)
      )
        opener.focus({ preventScroll: true });
    };
  });
  function close() {
    owner.dispose();
    onClose();
  }
  function apply() {
    if (!source || failed) return;
    try {
      if (owner.apply(edit)) onClose();
      else failed = true;
    } catch {
      failed = true;
    }
  }
  function keydown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (
      event.key === 'Enter' &&
      (!(event.target instanceof HTMLButtonElement) ||
        event.target.hasAttribute('data-crop-handle'))
    ) {
      event.preventDefault();
      apply();
    } else if (event.key === 'Tab') {
      const controls = focusables();
      const first = controls[0],
        last = controls.at(-1),
        active = dialog.ownerDocument.activeElement;
      if (!first) event.preventDefault();
      else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (active === last || active === dialog)) {
        event.preventDefault();
        first.focus();
      }
    }
  }
  function change(rect: PixelCrop, handle: Handle, dx: number, dy: number) {
    if (!source) return;
    const clamp = (n: number, min: number, max: number) =>
      Math.max(min, Math.min(max, Math.round(n)));
    if (handle === 'move') {
      crop = {
        ...rect,
        x: clamp(rect.x + dx, 0, source.width - rect.width),
        y: clamp(rect.y + dy, 0, source.height - rect.height),
      };
      return;
    }
    let left = rect.x,
      top = rect.y,
      right = rect.x + rect.width,
      bottom = rect.y + rect.height;
    if (handle.includes('w')) left = clamp(left + dx, 0, right - 1);
    else right = clamp(right + dx, left + 1, source.width);
    if (handle.includes('n')) top = clamp(top + dy, 0, bottom - 1);
    else bottom = clamp(bottom + dy, top + 1, source.height);
    crop = { x: left, y: top, width: right - left, height: bottom - top };
  }
  function start(event: PointerEvent, handle: Handle) {
    if (event.button !== 0 || !source || !preview) return;
    const box = preview.getBoundingClientRect();
    if (!box.width || !box.height) return;
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    target.focus();
    target.setPointerCapture?.(event.pointerId);
    drag = {
      handle,
      x: event.clientX,
      y: event.clientY,
      scaleX: source.width / box.width,
      scaleY: source.height / box.height,
      crop: { ...crop },
    };
  }
  function move(event: PointerEvent) {
    if (drag)
      change(
        drag.crop,
        drag.handle,
        (event.clientX - drag.x) * drag.scaleX,
        (event.clientY - drag.y) * drag.scaleY,
      );
  }
  function handleKey(event: KeyboardEvent, handle: Handle) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    change(
      crop,
      handle,
      event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
      event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0,
    );
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="backdrop"
  onpointerdown={(event) => {
    if (event.target === event.currentTarget) close();
  }}
>
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-label={labels.title}
    lang={htmlLang(lang)}
    dir={htmlDir(lang)}
    tabindex="-1"
    bind:this={dialog}
    onkeydown={keydown}
  >
    <h2>{labels.title}</h2>
    {#if mode === 'crop'}<p>{labels.cropHint}</p>{/if}
    {#if source}
      <div
        class="preview"
        data-image-preview
        bind:this={preview}
        style:width={`min(100%, calc(45vh * ${source.width / source.height}))`}
        style:aspect-ratio={`${source.width} / ${source.height}`}
      >
        <canvas bind:this={canvas} aria-label={labels.preview}></canvas>
        {#if mode === 'crop'}
          <div
            class="crop"
            style:left={`${(crop.x / source.width) * 100}%`}
            style:top={`${(crop.y / source.height) * 100}%`}
            style:width={`${(crop.width / source.width) * 100}%`}
            style:height={`${(crop.height / source.height) * 100}%`}
          >
            <button
              type="button"
              class="selection"
              data-crop-handle="move"
              aria-label={labels.cropSelection}
              onpointerdown={(e) => start(e, 'move')}
              onpointermove={move}
              onpointerup={() => (drag = null)}
              onpointercancel={() => (drag = null)}
              onkeydown={(e) => handleKey(e, 'move')}
            ></button>
            {#each handles as handle (handle.id)}
              <button
                type="button"
                class={`handle ${handle.id}`}
                data-crop-handle={handle.id}
                aria-label={handle.label}
                onpointerdown={(e) => start(e, handle.id)}
                onpointermove={move}
                onpointerup={() => (drag = null)}
                onpointercancel={() => (drag = null)}
                onkeydown={(e) => handleKey(e, handle.id)}
              ></button>
            {/each}
          </div>
        {/if}
      </div>
      {#if mode !== 'crop'}
        <label class="range"
          ><span>{mode === 'cutout' ? labels.tolerance : labels.opacityValue}</span><input
            aria-label={mode === 'cutout' ? labels.tolerance : labels.opacityValue}
            type="range"
            min="0"
            max="100"
            step="1"
            {value}
            oninput={(event) => (value = Number(event.currentTarget.value))}
          /><output>{value}%</output></label
        >
      {/if}
    {/if}
    {#if failed}<p role="alert">{labels.unavailable}</p>{/if}
    <footer>
      <button type="button" onclick={close}>{labels.cancel}</button><button
        type="button"
        data-image-apply
        disabled={!source || failed}
        onclick={apply}>{labels.apply}</button
      >
    </footer>
  </div>
</div>

<style>
  .backdrop {
    box-sizing: border-box;
    position: fixed;
    inset: 0;
    z-index: 200;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    place-items: center;
    padding: 12px;
    background: var(--color-bg-overlay);
  }
  .dialog {
    box-sizing: border-box;
    width: 560px;
    max-width: 100%;
    max-height: 100%;
    overflow: auto;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    font: var(--text-md) var(--font-ui);
  }
  h2 {
    margin: 0 0 12px;
    font-size: var(--text-lg);
  }
  p {
    margin: 8px 0 14px;
    color: var(--text-secondary);
  }
  .preview {
    position: relative;
    max-width: 100%;
    margin: 12px auto;
    background: repeating-conic-gradient(var(--surface-subtle) 0% 25%, var(--canvas) 0% 50%) 0 0 /
      16px 16px;
    overflow: hidden;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .crop {
    position: absolute;
    box-sizing: border-box;
    border: 1px solid var(--color-border-brand);
    box-shadow: 0 0 0 9999px var(--color-bg-overlay);
    pointer-events: none;
  }
  .selection {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    border: 0;
    background: transparent;
    cursor: move;
    touch-action: none;
    pointer-events: auto;
  }
  .handle {
    position: absolute;
    width: 14px;
    height: 14px;
    min-height: 0;
    padding: 0;
    border: 1px solid var(--color-border-brand);
    background: var(--surface);
    border-radius: 2px;
    touch-action: none;
    pointer-events: auto;
  }
  .nw {
    left: 0;
    top: 0;
    cursor: nwse-resize;
  }
  .ne {
    right: 0;
    top: 0;
    cursor: nesw-resize;
  }
  .sw {
    left: 0;
    bottom: 0;
    cursor: nesw-resize;
  }
  .se {
    right: 0;
    bottom: 0;
    cursor: nwse-resize;
  }
  .range {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-block: 16px;
  }
  .range input {
    flex: 1;
    min-width: 40px;
  }
  output {
    min-width: 4ch;
    text-align: end;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 18px;
  }
  button {
    min-height: var(--control-height);
    padding: 4px 12px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  button:hover {
    background: var(--hover);
  }
  button:focus-visible {
    outline: 2px solid var(--color-border-brand);
    outline-offset: -2px;
  }
  button:disabled {
    opacity: 0.5;
  }
</style>
