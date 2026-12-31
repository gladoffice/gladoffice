<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ANNOT } from '@/engine/pdfium/annots';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore, isAnnotation } from '@/app/stores/annotationStore';
  import {
    annotationActions,
    hexToRgb,
    pageAnnotations,
    rgbToHex,
  } from '@/app/annotations/annotationActions';
  import { t } from '@/web-svelte/reactive';
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte';
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte';
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte';
  import { markTyped } from '@gladoffice/ui/popover-dismiss';

  const document = documentStore;
  const annotation = annotationStore;
  const selected = $derived(annotation.current.selected);
  const info = $derived(
    selected && document.current.doc
      ? pageAnnotations(
          document.current.doc,
          selected.pageIndex,
          document.current.pageRevisions[selected.pageIndex] ?? 0,
        ).find((a) => isAnnotation(selected, selected.pageIndex, a))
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
      {#key `a${info.index}${info.name}`}
        <input
          class="text-input"
          defaultValue={info.author}
          oninput={(e) => markTyped(e.currentTarget)}
          onchange={(e) => update({ author: e.currentTarget.value })}
        />
      {/key}
    </label>
    <!-- a text box without a callout line draws its border in the text colour (pdf-agent.md) -->
    {#if ![ANNOT.TEXT, ANNOT.STAMP].includes(info.subtype as 1) && (info.subtype !== ANNOT.FREETEXT || info.callout)}
      <div class="prop">
        <span class="key">{t('review.stroke')}</span>
        <ColorDropdown
          label={t('review.stroke')}
          value={rgbToHex(info.color) ?? '#000000'}
          onPick={(hex) => hex && update({ color: hexToRgb(hex) })}
          data-testid="prop-stroke"
          command="annot-props.color"
        />
      </div>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.POLYGON, ANNOT.FREETEXT, ANNOT.LINE].includes(info.subtype as 5)}
      <div class="prop">
        <span class="key">{t('review.fill')}</span>
        <span class="swatches">
          <ColorDropdown
            label={t('review.fill')}
            value={rgbToHex(info.interiorColor) ?? '#ffffff'}
            onPick={(hex) => hex && update({ interiorColor: hexToRgb(hex) })}
            command="annot-props.fill"
          />
          {#if info.interiorColor}
            <button type="button" class="clear" onclick={() => update({ interiorColor: null })}
            data-command="annot-props.clearFill">
              {t('review.noFill')}
            </button>
          {/if}
        </span>
      </div>
    {/if}
    {#if [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.LINE, ANNOT.POLYGON, ANNOT.POLYLINE, ANNOT.INK, ANNOT.FREETEXT].includes(info.subtype as 5)}
      <label class="prop">
        <span class="key">{t('review.width')}</span>
        <UnitField
          value={info.strokeWidth}
          target={info.name}
          unit="pt"
          min={0}
          max={40}
          step={0.5}
          class="number-input"
          attrs={{ 'data-command': 'annot-props.width' }}
          onCommit={(n) => n !== null && n !== info.strokeWidth && update({ strokeWidth: n })}
        />
      </label>
    {/if}
    <div class="prop">
      <span class="key">{t('review.opacity')}</span>
      <!-- applied when a drag or the typing is done: each change rewrites the annotation -->
      <SliderField
        min={5}
        max={100}
        unit="%"
        label={t('review.opacity')}
        hideLabel
        value={Math.round(info.opacity * 100)}
        onchange={(n) => n !== Math.round(info.opacity * 100) && update({ opacity: n / 100 })}
        fieldAttrs={{ 'data-command': 'annot-props.opacity' }}
      />
    </div>
    {#if info.subtype === ANNOT.FREETEXT}
      <label class="prop">
        <span class="key">{t('dialogs.text.size')}</span>
        <UnitField
          value={info.fontSize ?? 12}
          target={info.name}
          unit="pt"
          min={4}
          max={120}
          class="number-input"
          attrs={{ 'data-command': 'annot-props.fontSize' }}
          onCommit={(n) => n !== null && n !== info.fontSize && update({ fontSize: n })}
        />
      </label>
    {/if}
    <div class="contents-label">
      {t('comments.contents')}
    </div>
    {#key `c${info.index}${info.name}${info.contents}`}
      <textarea
        class="contents-input"
        aria-label={t('comments.contents')}
        defaultValue={info.contents}
        data-testid="prop-contents"
        oninput={(e) => markTyped(e.currentTarget)}
        onchange={(e) => update({ contents: e.currentTarget.value })}></textarea>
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

  /* a UnitField's input (a child component's, so global inside a row) */
  .prop :global(.number-input) {
    height: 1.5rem;
    width: 5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.25rem;
    text-align: right;
    font-size: 12px;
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
