<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ANNOT } from '@/engine/pdfium/annots';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useAnnotationStore } from '@/app/stores/annotationStore';
  import {
    annotationActions,
    hexToRgb,
    pageAnnotations,
    rgbToHex,
  } from '@/app/annotations/annotationActions';
  import { t, watch } from '@/web-svelte/reactive';

  const document = watch(useDocumentStore);
  const annotation = watch(useAnnotationStore);
  const selected = $derived(annotation.current.selected);
  const info = $derived(
    selected && document.current.doc
      ? pageAnnotations(
          document.current.doc,
          selected.pageIndex,
          document.current.pageRevisions[selected.pageIndex] ?? 0,
        ).find((a) => a.name === selected.name)
      : undefined,
  );
  const update = (patch: Parameters<typeof annotationActions.update>[2]) =>
    void annotationActions.update(selected!.pageIndex, info!.index, patch);
</script>

{#if info && selected}
  <div class="px-3 py-2" data-testid="annotation-properties">
    <div class="mb-1 text-[11px] uppercase tracking-wide text-slate-500">
      {t('review.annotation')}
    </div>
    <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span class="text-slate-500">{t('comments.author')}</span>
      {#key `a${info.name}`}
        <input
          class="h-6 w-32 rounded border border-slate-300 px-1 text-[12px]"
          defaultValue={info.author}
          onblur={(e) =>
            e.currentTarget.value !== info.author && update({ author: e.currentTarget.value })}
        />
      {/key}
    </label>
    {#if ![ANNOT.TEXT, ANNOT.STAMP].includes(info.subtype as 1)}
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('review.stroke')}</span>
        <input
          type="color"
          value={rgbToHex(info.color) ?? '#000000'}
          oninput={(e) => update({ color: hexToRgb(e.currentTarget.value) })}
          class="h-6 w-10"
          data-testid="prop-stroke"
        />
      </label>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.POLYGON, ANNOT.FREETEXT, ANNOT.LINE].includes(info.subtype as 5)}
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('review.fill')}</span>
        <span class="flex items-center gap-1">
          <input
            type="color"
            value={rgbToHex(info.interiorColor) ?? '#ffffff'}
            oninput={(e) => update({ interiorColor: hexToRgb(e.currentTarget.value) })}
            class="h-6 w-10"
          />
          {#if info.interiorColor}
            <button
              type="button"
              class="text-[11px] text-slate-500 hover:underline"
              onclick={() => update({ interiorColor: null })}
            >
              {t('review.noFill')}
            </button>
          {/if}
        </span>
      </label>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.LINE, ANNOT.POLYGON, ANNOT.POLYLINE, ANNOT.INK, ANNOT.FREETEXT].includes(info.subtype as 5)}
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('review.width')}</span>
        {#key `w${info.name}${info.strokeWidth}`}
          <input
            type="number"
            min={0}
            max={40}
            step={0.5}
            class="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
            defaultValue={info.strokeWidth}
            onblur={(e) =>
              Number(e.currentTarget.value) !== info.strokeWidth &&
              update({ strokeWidth: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span class="text-slate-500">{t('review.opacity')}</span>
      <input
        type="range"
        min={5}
        max={100}
        value={Math.round(info.opacity * 100)}
        oninput={(e) => update({ opacity: Number(e.currentTarget.value) / 100 })}
        class="w-24"
      />
    </label>
    {#if info.subtype === ANNOT.FREETEXT}
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('dialogs.text.size')}</span>
        {#key `f${info.name}${info.fontSize}`}
          <input
            type="number"
            min={4}
            max={120}
            class="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
            defaultValue={info.fontSize ?? 12}
            onblur={(e) =>
              Number(e.currentTarget.value) !== info.fontSize &&
              update({ fontSize: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    <div class="mt-1 text-[12px] text-slate-500">
      {t('comments.contents')}
    </div>
    {#key `c${info.name}${info.contents}`}
      <textarea
        class="mt-1 h-24 w-full rounded border border-slate-300 p-1 text-[12px]"
        defaultValue={info.contents}
        data-testid="prop-contents"
        onblur={(e) =>
          e.currentTarget.value !== info.contents && update({ contents: e.currentTarget.value })}
      ></textarea>
    {/key}
    <button
      type="button"
      class="mt-2 text-[12px] text-red-600 hover:underline"
      onclick={() => void annotationActions.remove(selected.pageIndex, info.index)}
    >
      {t('comments.delete')}
    </button>
  </div>
{/if}
