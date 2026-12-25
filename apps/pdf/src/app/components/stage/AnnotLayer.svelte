<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ANNOT, type AnnotationInfo } from '@/engine/pdfium/annots';
  import { deviceRectToPage, rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { viewStore } from '@/app/stores/viewStore';
  import {
    annotationActions,
    pageAnnotations,
    rgbToHex,
  } from '@/app/annotations/annotationActions';
  import { isComposing } from '@gladoffice/ui/composing';
  import { t } from '@/web-svelte/reactive';

  const RESIZABLE = new Set<number>([ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.FREETEXT, ANNOT.STAMP]);
  const MOVABLE = new Set<number>([
    ANNOT.SQUARE,
    ANNOT.CIRCLE,
    ANNOT.FREETEXT,
    ANNOT.STAMP,
    ANNOT.TEXT,
    ANNOT.INK,
    ANNOT.LINE,
    ANNOT.POLYGON,
    ANNOT.POLYLINE,
  ]);
  const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
  type Handle = (typeof HANDLES)[number];

  /** Hit-testing, selection handles, moving/resizing and inline text editing for annotations. */
  let {
    pageIndex,
    zoom,
    revision,
  }: {
    pageIndex: number;
    zoom: number;
    revision: number;
  } = $props();
  const documentState = documentStore;
  const view = viewStore;
  const annotation = annotationStore;
  const doc = $derived(documentState.current.doc);
  const tool = $derived(view.current.tool);
  const selected = $derived(annotation.current.selected);
  const editing = $derived(annotation.current.editing);
  let drag = $state<{
    index: number;
    handle: Handle | 'move';
    start: { x: number; y: number };
    rect: DeviceRect;
    preview: DeviceRect;
  } | null>(null);
  let editor = $state<HTMLTextAreaElement>();

  const items = $derived.by(() => {
    if (!doc || doc.isDisposed) return [] as { info: AnnotationInfo; device: DeviceRect }[];
    return pageAnnotations(doc, pageIndex, revision).map((info) => ({
      info,
      device: rectToDevice(doc, pageIndex, info.rect, zoom),
    }));
  });

  $effect(() => {
    if (editing?.pageIndex === pageIndex) editor?.focus();
  });

  const interactive = $derived(tool === 'hand' || tool === 'select' || tool === 'eraser');
  const commitDrag = () => {
    if (!drag || !doc) return;
    const d = drag;
    drag = null;
    const before = d.rect;
    const after = d.preview;
    if (
      Math.abs(after.left - before.left) < 1 &&
      Math.abs(after.top - before.top) < 1 &&
      Math.abs(after.width - before.width) < 1 &&
      Math.abs(after.height - before.height) < 1
    )
      return;
    const item = items.find((i) => i.info.index === d.index);
    if (!item) return;
    if (d.handle === 'move') {
      const p0 = deviceRectToPage(
        doc,
        pageIndex,
        before.left,
        before.top,
        before.left + 1,
        before.top + 1,
        zoom,
      );
      const p1 = deviceRectToPage(
        doc,
        pageIndex,
        after.left,
        after.top,
        after.left + 1,
        after.top + 1,
        zoom,
      );
      void annotationActions.update(pageIndex, d.index, {
        translate: { dx: p1.left - p0.left, dy: p1.top - p0.top },
      });
    } else {
      const rect = deviceRectToPage(
        doc,
        pageIndex,
        after.left,
        after.top,
        after.left + after.width,
        after.top + after.height,
        zoom,
      );
      void annotationActions.update(pageIndex, d.index, { rect });
    }
  };
</script>

<div class="annot-layer" style:pointer-events="none" data-testid={`annot-layer-${pageIndex}`}>
  {#each items as { info, device } (info.index)}
    {@const isSel = selected?.pageIndex === pageIndex && selected.name === info.name}
    {@const isEditing = isSel && editing?.name === info.name}
    {@const box = drag && drag.index === info.index ? drag.preview : device}
    {@const isNote = info.subtype === ANNOT.TEXT}
    {@const isRedact = info.subtype === ANNOT.REDACT}
    {#if !(info.flags & 2) && !info.inReplyTo}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        data-testid={`annot-${pageIndex}-${info.index}`}
        data-subtype={info.subtype}
        class={[
          'annot',
          interactive && 'interactive',
          isSel && 'selected',
          MOVABLE.has(info.subtype) && isSel && 'movable',
          isRedact && 'redact',
        ]}
        style:left={`${box.left}px`}
        style:top={`${box.top}px`}
        style:width={`${Math.max(box.width, isNote ? 20 * zoom : 2)}px`}
        style:height={`${Math.max(box.height, isNote ? 20 * zoom : 2)}px`}
        style:pointer-events={interactive ? 'auto' : 'none'}
        onpointerdown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          if (tool === 'eraser') {
            if (info.subtype === ANNOT.INK) void annotationActions.remove(pageIndex, info.index);
            return;
          }
          annotationStore.getState().select({ pageIndex, index: info.index, name: info.name });
          if (!MOVABLE.has(info.subtype) || isEditing) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag = {
            index: info.index,
            handle: 'move',
            start: { x: e.clientX, y: e.clientY },
            rect: device,
            preview: device,
          };
        }}
        onpointermove={(e) => {
          if (!drag || drag.index !== info.index || drag.handle !== 'move') return;
          const dx = e.clientX - drag.start.x;
          const dy = e.clientY - drag.start.y;
          drag = {
            ...drag,
            preview: { ...drag.rect, left: drag.rect.left + dx, top: drag.rect.top + dy },
          };
        }}
        onpointerup={commitDrag}
        ondblclick={(e) => {
          e.stopPropagation();
          if (info.subtype === ANNOT.FREETEXT)
            annotationStore
              .getState()
              .setEditing({ pageIndex, index: info.index, name: info.name });
          else if (info.subtype === ANNOT.TEXT) viewStore.getState().setLeftPanel('comments');
        }}
        title={info.contents || undefined}
      >
        {#if isNote}
          <svg viewBox="0 0 20 20" class="note" aria-hidden="true">
            <path
              d="M2 3.5A1.5 1.5 0 0 1 3.5 2h13A1.5 1.5 0 0 1 18 3.5v9a1.5 1.5 0 0 1-1.5 1.5H8l-4 4v-4H3.5A1.5 1.5 0 0 1 2 12.5z"
              fill={rgbToHex(info.color) ?? '#ffd200'}
              stroke="#6b5200"
              stroke-width="0.8"
            />
            <path d="M5.5 6h9M5.5 9h9" stroke="#6b5200" stroke-width="1" stroke-linecap="round" />
          </svg>
        {/if}
        {#if isEditing}
          <textarea
            bind:this={editor}
            data-testid="freetext-editor"
            aria-label={t('ribbon.review.textBox')}
            defaultValue={info.contents}
            class="freetext-editor"
            style:font-size={`${(info.fontSize ?? 12) * zoom}px`}
            onpointerdown={(e) => e.stopPropagation()}
            onblur={(e) => {
              const next = e.currentTarget.value;
              annotationStore.getState().setEditing(null);
              if (next !== info.contents)
                void annotationActions.update(pageIndex, info.index, { contents: next });
            }}
            onkeydown={(e) => {
              if (e.key === 'Escape' && !isComposing(e)) {
                e.preventDefault();
                annotationStore.getState().setEditing(null);
              }
              e.stopPropagation();
            }}></textarea>
        {/if}
        {#if isSel && !isEditing && RESIZABLE.has(info.subtype)}
          {#each HANDLES as h (h)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <span
              data-handle={h}
              class="handle"
              style:left={h.includes('w')
                ? '-6px'
                : h.includes('e')
                  ? 'calc(100% - 4px)'
                  : 'calc(50% - 5px)'}
              style:top={h.includes('n')
                ? '-6px'
                : h.includes('s')
                  ? 'calc(100% - 4px)'
                  : 'calc(50% - 5px)'}
              style:cursor={`${h}-resize`}
              style:pointer-events="auto"
              onpointerdown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                drag = {
                  index: info.index,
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
                if (h.includes('e')) width = Math.max(8, width + dx);
                if (h.includes('s')) height = Math.max(8, height + dy);
                if (h.includes('w')) {
                  left += Math.min(dx, width - 8);
                  width = Math.max(8, width - dx);
                }
                if (h.includes('n')) {
                  top += Math.min(dy, height - 8);
                  height = Math.max(8, height - dy);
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
    {/if}
  {/each}
</div>

<style>
  .annot-layer {
    position: absolute;
    inset: 0;
  }

  .annot {
    position: absolute;
  }

  .selected {
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--accent);
  }

  /* Before .interactive: a movable selection under an interactive tool shows the pointer. */
  .movable {
    cursor: move;
  }

  .interactive {
    cursor: pointer;
  }

  .redact {
    border-style: solid;
    border-width: 1px;
    border-color: var(--danger);
    background-color: color-mix(in oklab, var(--danger) 10%, transparent);
  }

  @media (hover: hover) {
    .redact:hover {
      background-color: var(--color-black);
    }
  }

  .note {
    height: 100%;
    width: 100%;
    filter: drop-shadow(0 1px 2px var(--pdf-black-10)) drop-shadow(0 1px 1px var(--pdf-black-6));
  }

  .freetext-editor {
    position: absolute;
    inset: 0;
    resize: none;
    background-color: color-mix(in oklab, var(--paper-white) 95%, transparent);
    padding: 0.25rem;
    color: var(--paper-slate-900);
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--accent);
  }

  .handle {
    position: absolute;
    height: 0.625rem;
    width: 0.625rem;
    border-radius: var(--radius-sm);
    border-style: solid;
    border-width: 1px;
    border-color: var(--accent);
    background-color: var(--paper-white);
  }
</style>
