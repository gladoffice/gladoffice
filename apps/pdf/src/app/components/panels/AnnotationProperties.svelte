<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ANNOT } from '@/engine/pdfium/annots';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import {
    annotationActions,
    hexToRgb,
    pageAnnotations,
    rgbToHex,
  } from '@/app/annotations/annotationActions';
  import { t, watch } from '@/web-svelte/reactive';

  const document = watch(documentStore);
  const annotation = watch(annotationStore);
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
  <div class="annotation-properties" data-testid="annotation-properties">
    <div class="box">
      {t('review.annotation')}
    </div>
    <label class="label">
      <span class="text">{t('comments.author')}</span>
      {#key `a${info.name}`}
        <input
          class="input"
          defaultValue={info.author}
          onblur={(e) =>
            e.currentTarget.value !== info.author && update({ author: e.currentTarget.value })}
        />
      {/key}
    </label>
    {#if ![ANNOT.TEXT, ANNOT.STAMP].includes(info.subtype as 1)}
      <label class="label">
        <span class="text">{t('review.stroke')}</span>
        <input
          type="color"
          value={rgbToHex(info.color) ?? '#000000'}
          oninput={(e) => update({ color: hexToRgb(e.currentTarget.value) })}
          class="prop-stroke"
          data-testid="prop-stroke"
        />
      </label>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.POLYGON, ANNOT.FREETEXT, ANNOT.LINE].includes(info.subtype as 5)}
      <label class="label">
        <span class="text">{t('review.fill')}</span>
        <span class="label-text">
          <input
            type="color"
            value={rgbToHex(info.interiorColor) ?? '#ffffff'}
            oninput={(e) => update({ interiorColor: hexToRgb(e.currentTarget.value) })}
            class="prop-stroke"
          />
          {#if info.interiorColor}
            <button type="button" class="button" onclick={() => update({ interiorColor: null })}>
              {t('review.noFill')}
            </button>
          {/if}
        </span>
      </label>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.LINE, ANNOT.POLYGON, ANNOT.POLYLINE, ANNOT.INK, ANNOT.FREETEXT].includes(info.subtype as 5)}
      <label class="label">
        <span class="text">{t('review.width')}</span>
        {#key `w${info.name}${info.strokeWidth}`}
          <input
            type="number"
            min={0}
            max={40}
            step={0.5}
            class="number-input"
            defaultValue={info.strokeWidth}
            onblur={(e) =>
              Number(e.currentTarget.value) !== info.strokeWidth &&
              update({ strokeWidth: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    <label class="label">
      <span class="text">{t('review.opacity')}</span>
      <input
        type="range"
        min={5}
        max={100}
        value={Math.round(info.opacity * 100)}
        oninput={(e) => update({ opacity: Number(e.currentTarget.value) / 100 })}
        class="range-input"
      />
    </label>
    {#if info.subtype === ANNOT.FREETEXT}
      <label class="label">
        <span class="text">{t('dialogs.text.size')}</span>
        {#key `f${info.name}${info.fontSize}`}
          <input
            type="number"
            min={4}
            max={120}
            class="number-input"
            defaultValue={info.fontSize ?? 12}
            onblur={(e) =>
              Number(e.currentTarget.value) !== info.fontSize &&
              update({ fontSize: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    <div class="annotation-properties-box">
      {t('comments.contents')}
    </div>
    {#key `c${info.name}${info.contents}`}
      <textarea
        class="prop-contents"
        defaultValue={info.contents}
        data-testid="prop-contents"
        onblur={(e) =>
          e.currentTarget.value !== info.contents && update({ contents: e.currentTarget.value })}
      ></textarea>
    {/key}
    <button
      type="button"
      class="annotation-properties-button"
      onclick={() => void annotationActions.remove(selected.pageIndex, info.index)}
    >
      {t('comments.delete')}
    </button>
  </div>
{/if}

<style>
  .annotation-properties {
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
  }

  .box {
    margin-bottom: 0.25rem;
    font-size: 11px;
    letter-spacing: 0.025em;
    color: var(--text-muted);
    text-transform: uppercase;
  }

  .label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-block: 0.25rem;
    font-size: 12px;
  }

  .text {
    color: var(--text-muted);
  }

  .input {
    height: 1.5rem;
    width: 8rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.25rem;
    font-size: 12px;
  }

  .prop-stroke {
    height: 1.5rem;
    width: 2.5rem;
  }

  .label-text {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .button {
    font-size: 11px;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .button:hover {
      text-decoration-line: underline;
    }
  }

  .number-input {
    height: 1.5rem;
    width: 4rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.25rem;
    text-align: right;
    font-size: 12px;
  }

  .range-input {
    width: 6rem;
  }

  .annotation-properties-box {
    margin-top: 0.25rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .prop-contents {
    margin-top: 0.25rem;
    height: 6rem;
    width: 100%;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding: 0.25rem;
    font-size: 12px;
  }

  .annotation-properties-button {
    margin-top: 0.5rem;
    font-size: 12px;
    color: var(--danger);
  }

  @media (hover: hover) {
    .annotation-properties-button:hover {
      text-decoration-line: underline;
    }
  }
</style>
