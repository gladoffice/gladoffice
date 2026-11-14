<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    captureVisualSignatureTarget,
    type VisualSignatureTarget,
  } from '@/app/forms/signature-placement';
  import { FIELD, defaultFieldRect, type FormField } from '@/engine/pdfium/forms';
  import {
    deviceRectToPage,
    deviceToPage,
    rectToDevice,
    type DeviceRect,
  } from '@/engine/pdfium/coords';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore, isFormTool } from '@/app/stores/viewStore';
  import { formActions, pageFields, TOOL_FIELD_TYPE, formStore } from '@/app/forms/formActions';
  import FillControl from './FormFillControl.svelte';
  import { watch } from '@/web-svelte/reactive';

  const HANDLES = ['nw', 'ne', 'se', 'sw'] as const;

  /**
   * Form widgets: HTML controls for filling in viewer mode; hit boxes with
   * move/resize while the Forms tab is active; drag-to-place for field tools.
   */
  let {
    pageIndex,
    zoom,
    revision,
    design,
    onSignField,
  }: {
    pageIndex: number;
    zoom: number;
    revision: number;
    design: boolean;
    onSignField?: (target: VisualSignatureTarget) => void;
  } = $props();
  const documentState = watch(documentStore);
  const view = watch(viewStore);
  const form = watch(formStore);
  const doc = $derived(documentState.current.doc);
  const generation = $derived(documentState.current.sourceGeneration);
  const tool = $derived(view.current.tool);
  const selected = $derived(form.current.selected);
  const filling = $derived(form.current.filling);
  let band = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  let drag = $state<{
    index: number;
    handle: string;
    start: { x: number; y: number };
    rect: DeviceRect;
    preview: DeviceRect;
  } | null>(null);
  let layer: HTMLDivElement;

  const items = $derived.by(() => {
    if (!doc || doc.isDisposed)
      return [] as {
        field: FormField;
        device: DeviceRect;
        signatureTarget: VisualSignatureTarget | null;
      }[];
    return pageFields(doc, pageIndex, revision).map((field) => ({
      field,
      device: rectToDevice(doc, pageIndex, field.rect, zoom),
      signatureTarget:
        field.type === FIELD.SIGNATURE
          ? captureVisualSignatureTarget(pageIndex, field.index)
          : null,
    }));
  });

  const placing = $derived(isFormTool(tool));
  const local = (e: PointerEvent) => {
    const r = layer.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const finishPlacement = () => {
    if (!band || !doc) return;
    const b = band;
    band = null;
    const type = TOOL_FIELD_TYPE[tool];
    if (type === undefined) return;
    const small = Math.abs(b.x1 - b.x0) < 6 && Math.abs(b.y1 - b.y0) < 6;
    const info = documentStore.getState().pages[pageIndex]!;
    const rect = small
      ? (() => {
          const p = deviceToPage(doc, pageIndex, b.x0, b.y0, zoom);
          return defaultFieldRect(type, p.x, p.y, info.width);
        })()
      : deviceRectToPage(doc, pageIndex, b.x0, b.y0, b.x1, b.y1, zoom);
    if (type === FIELD.SIGNATURE) {
      void formActions.createSignatureField(pageIndex, rect);
      viewStore.getState().setTool('hand');
      return;
    }
    const spec = { type, rect } as Parameters<typeof formActions.create>[1];
    if (type === FIELD.COMBOBOX || type === FIELD.LISTBOX)
      spec.options = ['Option 1', 'Option 2', 'Option 3'];
    if (type === FIELD.PUSHBUTTON) spec.value = 'Button';
    if (type === FIELD.RADIOBUTTON) {
      // Radios placed one after another join the same group.
      const existing = items.filter((i) => i.field.type === FIELD.RADIOBUTTON);
      spec.name = existing[0]?.field.name;
      spec.exportValue = `Choice${existing.length + 1}`;
    }
    void formActions.create(pageIndex, spec);
    viewStore.getState().setTool('hand');
  };

  const commitDrag = () => {
    if (!drag || !doc) return;
    const d = drag;
    drag = null;
    if (
      Math.abs(d.preview.left - d.rect.left) < 1 &&
      Math.abs(d.preview.top - d.rect.top) < 1 &&
      Math.abs(d.preview.width - d.rect.width) < 1 &&
      Math.abs(d.preview.height - d.rect.height) < 1
    )
      return;
    const rect = deviceRectToPage(
      doc,
      pageIndex,
      d.preview.left,
      d.preview.top,
      d.preview.left + d.preview.width,
      d.preview.top + d.preview.height,
      zoom,
    );
    void formActions.update(pageIndex, d.index, { rect });
  };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={layer}
  class={['form-layer', placing && 'placing']}
  style:pointer-events={placing ? 'auto' : 'none'}
  data-testid={`form-layer-${pageIndex}`}
  onpointerdown={(e) => {
    if (!placing || e.button !== 0) return;
    const p = local(e);
    band = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  }}
  onpointermove={(e) => {
    if (band) {
      const p = local(e);
      band = { ...band, x1: p.x, y1: p.y };
    }
  }}
  onpointerup={finishPlacement}
>
  {#if band}
    <div
      class="box"
      style:left={`${Math.min(band.x0, band.x1)}px`}
      style:top={`${Math.min(band.y0, band.y1)}px`}
      style:width={`${Math.abs(band.x1 - band.x0)}px`}
      style:height={`${Math.abs(band.y1 - band.y0)}px`}
    ></div>
  {/if}
  {#each items as { field, device, signatureTarget } (`${field.index}:${field.name}`)}
    {@const isSel =
      selected?.pageIndex === pageIndex &&
      selected.name === field.name &&
      selected.index === field.index}
    {@const box = drag && drag.index === field.index ? drag.preview : device}
    {@const style = `left: ${box.left}px; top: ${box.top}px; width: ${Math.max(box.width, 4)}px; height: ${Math.max(box.height, 4)}px; pointer-events: ${placing ? 'none' : 'auto'}`}
    {#if design && (!filling || placing)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        data-testid={`field-${pageIndex}-${field.index}`}
        data-field-type={field.type}
        class={['form-layer-box', isSel ? 'sel' : 'not-sel']}
        {style}
        title={field.name}
        onpointerdown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          formStore.getState().select({ pageIndex, index: field.index, name: field.name });
          e.currentTarget.setPointerCapture(e.pointerId);
          drag = {
            index: field.index,
            handle: 'move',
            start: { x: e.clientX, y: e.clientY },
            rect: device,
            preview: device,
          };
        }}
        onpointermove={(e) => {
          if (!drag || drag.index !== field.index) return;
          const dx = e.clientX - drag.start.x;
          const dy = e.clientY - drag.start.y;
          if (drag.handle === 'move') {
            drag = {
              ...drag,
              preview: { ...drag.rect, left: drag.rect.left + dx, top: drag.rect.top + dy },
            };
          } else {
            let { left, top, width, height } = drag.rect;
            if (drag.handle.includes('e')) width = Math.max(6, width + dx);
            if (drag.handle.includes('s')) height = Math.max(6, height + dy);
            if (drag.handle.includes('w')) {
              left += Math.min(dx, width - 6);
              width = Math.max(6, width - dx);
            }
            if (drag.handle.includes('n')) {
              top += Math.min(dy, height - 6);
              height = Math.max(6, height - dy);
            }
            drag = { ...drag, preview: { left, top, width, height } };
          }
        }}
        onpointerup={commitDrag}
      >
        <span class="text">{field.name}</span>
        {#if isSel}
          {#each HANDLES as h (h)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <span
              class="form-layer-box-text"
              style:left={h.includes('w') ? '-4px' : 'calc(100% - 4px)'}
              style:top={h.includes('n') ? '-4px' : 'calc(100% - 4px)'}
              style:cursor={`${h}-resize`}
              onpointerdown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                drag = {
                  index: field.index,
                  handle: h,
                  start: { x: e.clientX, y: e.clientY },
                  rect: device,
                  preview: device,
                };
              }}
              onpointermove={(e) => {
                if (!drag || drag.handle !== h) return;
                const dx = e.clientX - drag.start.x;
                const dy = e.clientY - drag.start.y;
                let { left, top, width, height } = drag.rect;
                if (h.includes('e')) width = Math.max(6, width + dx);
                if (h.includes('s')) height = Math.max(6, height + dy);
                if (h.includes('w')) {
                  left += Math.min(dx, width - 6);
                  width = Math.max(6, width - dx);
                }
                if (h.includes('n')) {
                  top += Math.min(dy, height - 6);
                  height = Math.max(6, height - dy);
                }
                drag = { ...drag, preview: { left, top, width, height } };
              }}
              onpointerup={(e) => {
                e.stopPropagation();
                commitDrag();
              }}
            ></span>
          {/each}
        {/if}
      </div>
    {:else}
      {#key `${generation}:${pageIndex}:${field.index}:${field.name}:${field.type}`}
        <FillControl {field} {pageIndex} {style} {zoom} {onSignField} {signatureTarget} />
      {/key}
    {/if}
  {/each}
</div>

<style>
  .form-layer {
    position: absolute;
    inset: 0;
  }

  .placing {
    cursor: crosshair;
  }

  .box {
    pointer-events: none;
    position: absolute;
    border-style: dashed;
    border-width: 1px;
    border-color: var(--accent);
    background-color: color-mix(in oklab, var(--accent) 10%, transparent);
  }

  .form-layer-box {
    position: absolute;
    cursor: move;
    border-style: solid;
    border-width: 1px;
  }

  .sel {
    border-color: var(--accent);
    background-color: color-mix(in oklab, var(--accent) 10%, transparent);
  }

  .not-sel {
    border-style: dashed;
    border-color: color-mix(in oklab, var(--accent) 70%, transparent);
  }

  @media (hover: hover) {
    .not-sel:hover {
      background-color: color-mix(in oklab, var(--accent) 10%, transparent);
    }
  }

  .text {
    position: absolute;
    top: -1rem;
    left: 0;
    border-radius: 0.25rem;
    background-color: var(--accent);
    padding-inline: 0.25rem;
    font-size: 9px;
    line-height: 1rem;
    white-space: nowrap;
    color: var(--paper-white);
  }

  .form-layer-box-text {
    position: absolute;
    height: 0.5rem;
    width: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--accent);
    background-color: var(--paper-white);
  }
</style>
