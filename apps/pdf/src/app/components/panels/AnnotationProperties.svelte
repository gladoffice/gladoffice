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
    <div class="kind">
      {t('review.annotation')}
    </div>
    <label class="prop">
      <span class="key">{t('comments.author')}</span>
      {#key `a${info.name}`}
        <input
          class="text-input"
          defaultValue={info.author}
          onblur={(e) =>
            e.currentTarget.value !== info.author && update({ author: e.currentTarget.value })}
        />
      {/key}
    </label>
    {#if ![ANNOT.TEXT, ANNOT.STAMP].includes(info.subtype as 1)}
      <label class="prop">
        <span class="key">{t('review.stroke')}</span>
        <input
          type="color"
          value={rgbToHex(info.color) ?? '#000000'}
          oninput={(e) => update({ color: hexToRgb(e.currentTarget.value) })}
          class="color-input"
          data-testid="prop-stroke"
          data-command="annot-props.color"
        />
      </label>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.POLYGON, ANNOT.FREETEXT, ANNOT.LINE].includes(info.subtype as 5)}
      <label class="prop">
        <span class="key">{t('review.fill')}</span>
        <span class="swatches">
          <input
            type="color"
            value={rgbToHex(info.interiorColor) ?? '#ffffff'}
            oninput={(e) => update({ interiorColor: hexToRgb(e.currentTarget.value) })}
            class="color-input"
            data-command="annot-props.fill"
          />
          {#if info.interiorColor}
            <button type="button" class="clear" onclick={() => update({ interiorColor: null })}
            data-command="annot-props.clearFill">
              {t('review.noFill')}
            </button>
          {/if}
        </span>
      </label>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.LINE, ANNOT.POLYGON, ANNOT.POLYLINE, ANNOT.INK, ANNOT.FREETEXT].includes(info.subtype as 5)}
      <label class="prop">
        <span class="key">{t('review.width')}</span>
        {#key `w${info.name}${info.strokeWidth}`}
          <input
            type="number"
            min={0}
            max={40}
            step={0.5}
            class="number-input"
            data-command="annot-props.width"
            defaultValue={info.strokeWidth}
            onblur={(e) =>
              Number(e.currentTarget.value) !== info.strokeWidth &&
              update({ strokeWidth: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    <label class="prop">
      <span class="key">{t('review.opacity')}</span>
      <input
        type="range"
        min={5}
        max={100}
        value={Math.round(info.opacity * 100)}
        oninput={(e) => update({ opacity: Number(e.currentTarget.value) / 100 })}
        class="range-input"
        data-command="annot-props.opacity"
      />
    </label>
    {#if info.subtype === ANNOT.FREETEXT}
      <label class="prop">
        <span class="key">{t('dialogs.text.size')}</span>
        {#key `f${info.name}${info.fontSize}`}
          <input
            type="number"
            min={4}
            max={120}
            class="number-input"
            data-command="annot-props.fontSize"
            defaultValue={info.fontSize ?? 12}
            onblur={(e) =>
              Number(e.currentTarget.value) !== info.fontSize &&
              update({ fontSize: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    <div class="contents-label">
      {t('comments.contents')}
    </div>
    {#key `c${info.name}${info.contents}`}
      <textarea
        class="contents-input"
        defaultValue={info.contents}
        data-testid="prop-contents"
        onblur={(e) =>
          e.currentTarget.value !== info.contents && update({ contents: e.currentTarget.value })}
      ></textarea>
    {/key}
    <button
      type="button"
      class="delete"
      onclick={() => void annotationActions.remove(selected.pageIndex, info.index)}
      data-command="annot-props.delete"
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

  .kind {
    margin-bottom: 0.25rem;
    font-size: 11px;
    letter-spacing: 0.025em;
    color: var(--text-muted);
    text-transform: uppercase;
  }

  .prop {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-block: 0.25rem;
    font-size: 12px;
  }

  .key {
    color: var(--text-muted);
  }

  .text-input {
    height: 1.5rem;
    width: 8rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.25rem;
    font-size: 12px;
  }

  .color-input {
    height: 1.5rem;
    width: 2.5rem;
  }

  .swatches {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .clear {
    font-size: 11px;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .clear:hover {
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

  .contents-label {
    margin-top: 0.25rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .contents-input {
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

  .delete {
    margin-top: 0.5rem;
    font-size: 12px;
    color: var(--danger);
  }

  @media (hover: hover) {
    .delete:hover {
      text-decoration-line: underline;
    }
  }
</style>
