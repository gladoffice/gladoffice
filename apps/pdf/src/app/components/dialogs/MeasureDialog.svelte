<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { currentDocumentBytes } from '@/app/editor/editorSession';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { renderPage, type RenderedBitmap } from '@/engine/pdfium/render';
  import {
    addMeasurement,
    calibratedRatio,
    measurementLabel,
    UNITS,
    type MeasureKind,
    type MeasureUnit,
  } from '@/engine/measure';
  import type { Point } from '@/engine/pdfium/annots';
  import BitmapCanvas from '../BitmapCanvas.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import NumberInput from './NumberInput.svelte';
  import { field, input } from './form';

  let { onClose }: { onClose: () => void } = $props();
  const document = watch(documentStore);
  let page = $state(viewStore.getState().currentPage);
  let kind = $state<MeasureKind>('distance');
  let unit = $state<MeasureUnit>('mm');
  let ratio = $state(1);
  let known = $state(100);
  let calibrating = $state(false);
  let points = $state.raw<Point[]>([]);
  let bitmap = $state.raw<RenderedBitmap>();
  let size = $state({ width: 1, height: 1 });
  let error = $state('');
  const count = $derived(document.current.pages.length);
  $effect(() => {
    const index = page;
    let active = true;
    void currentDocumentBytes()
      .then(() => {
        if (!active) return;
        const doc = documentStore.getState().doc;
        if (!doc) return;
        const info = doc.pageInfo(index);
        size = info;
        bitmap = renderPage(doc, index, { scale: 1400 / Math.max(info.width, info.height) });
      })
      .catch((e) => {
        if (active) error = String(e);
      });
    return () => (active = false);
  });
  const measurement = $derived({ kind, unit, ratio, points });
  const result = $derived.by(() => {
    let label = '',
      invalid = '';
    try {
      label = measurementLabel(measurement);
    } catch (e) {
      if (points.length >= (kind === 'distance' ? 2 : 3)) invalid = (e as Error).message;
    }
    return { label, invalid };
  });
  const calibrate = () => {
    try {
      ratio = calibratedRatio(points, known, unit);
      calibrating = false;
      points = [];
      error = '';
    } catch (e) {
      error = String(e);
    }
  };
  const apply = async () => {
    const index = page,
      spec = measurement;
    if (await runDocumentOp('measure', (doc) => addMeasurement(doc, index, spec))) onClose();
  };
</script>

<Modal {onClose} title={t('measure.title')} width="lg" testId="measure-dialog">
  <div class="panel">
    <div class="settings">
      <label class={field}>
        <span class="label">{t('compare.page')} </span>
        <select
          class={input}
          value={String(page)}
          onchange={(e) => {
            bitmap = undefined;
            points = [];
            page = Number(e.currentTarget.value);
          }}
        >
          {#each Array.from({ length: count }, (_, i) => i) as i}
            <option value={String(i)}>
              {i + 1}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="label">{t('measure.mode')} </span>
        <select
          class={input}
          value={kind}
          onchange={(e) => {
            kind = e.currentTarget.value as MeasureKind;
            points = [];
          }}
          disabled={calibrating}
        >
          {#each ['distance', 'perimeter', 'area'] as v}
            <option value={v}>
              {t(`measure.${v}`)}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="label">{t('measure.unit')} </span>
        <select class={input} bind:value={unit}>
          {#each Object.keys(UNITS) as v}
            <option value={v}>{v} </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="label">{t('measure.scale')} </span>
        <NumberInput bind:value={ratio} min={0.000001} max={1e9} step={0.001} />
      </label>
    </div>
    <p class="help">
      {t(calibrating ? 'measure.calibrationHelp' : 'measure.help')}
    </p>
    <div class="tools">
      <Button
        onclick={() => {
          calibrating = !calibrating;
          points = [];
        }}
      >
        {t(calibrating ? 'common.cancel' : 'measure.calibrate')}
      </Button>
      {#if calibrating}
        <label class={field}>
          <span class="label">{t('measure.knownLength')} ({unit})</span>
          <NumberInput bind:value={known} min={0.000001} />
        </label>
        <Button disabled={points.length !== 2} onclick={calibrate}>{t('common.apply')}</Button>
      {/if}
      <Button disabled={!points.length} onclick={() => (points = points.slice(0, -1))}>
        {t('measure.undoPoint')}
      </Button>
      <Button disabled={!points.length} onclick={() => (points = [])}>
        {t('measure.clear')}
      </Button>
      {#if !calibrating}
        <output class="result" data-testid="measure-result">
          {result.label}
        </output>
      {/if}
    </div>
    {#if error || result.invalid}
      <p role="alert" class="alert">
        {error || result.invalid}
      </p>
    {/if}
    <div class="viewport">
      {#if bitmap}
        <div
          class="frame"
          style:width={`${Math.min(620, size.width * 0.8)}px`}
          style:max-width="100%"
        >
          <BitmapCanvas {bitmap} label={t('measure.title')} />
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <svg
            viewBox={`0 0 ${size.width} ${size.height}`}
            class="overlay"
            data-testid="measure-canvas"
            aria-label={t('measure.help')}
            onpointerdown={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const { width, height } = size;
              const point = {
                x: Math.max(0, Math.min(width, ((event.clientX - rect.left) / rect.width) * width)),
                y: Math.max(
                  0,
                  Math.min(height, ((event.clientY - rect.top) / rect.height) * height),
                ),
              };
              points =
                points.length >= 1000
                  ? points
                  : (calibrating || kind === 'distance') && points.length === 2
                    ? [point]
                    : [...points, point];
            }}
          >
            <polyline
              points={[
                ...points,
                ...(!calibrating && kind !== 'distance' && points.length > 2 ? [points[0]!] : []),
              ]
                .map((p) => `${p.x},${p.y}`)
                .join(' ')}
              fill={!calibrating && kind === 'area'
                ? 'color-mix(in srgb, var(--pdf-selection-outline) 13%, transparent)'
                : 'none'}
              stroke="var(--pdf-selection-outline)"
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            />
            {#each points as p}
              <circle
                cx={p.x}
                cy={p.y}
                r={4}
                fill="var(--pdf-selection-outline)"
                stroke="var(--surface)"
              />{/each}
          </svg>
        </div>
      {/if}
    </div>
  </div>
  <div class="actions">
    <Button onclick={onClose}>{t('common.close')}</Button>
    <Button
      variant="primary"
      disabled={!result.label || calibrating}
      onclick={apply}
      testId="measure-save"
    >
      {t('measure.save')}
    </Button>
  </div>
</Modal>

<style>
  :where(.panel > :global(:not(:last-child))) {
    margin-block-start: 0;
    margin-block-end: 0.75rem;
  }

  .settings {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (width >= 640px) {
    .settings {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .label {
    margin-bottom: 0.25rem;
    display: block;
  }

  .help {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem;
  }

  .result {
    margin-left: auto;
    font-size: 15px;
    font-weight: 600;
  }

  .alert {
    font-size: 12px;
    color: var(--danger);
  }

  .viewport {
    max-height: min(440px, 40dvh);
    overflow: auto;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    background-color: var(--bg-hover-subtle);
    padding: 0.5rem;
  }

  .frame {
    position: relative;
    margin-inline: auto;
  }

  .frame :global(canvas) {
    width: 100%;
  }

  .overlay {
    position: absolute;
    inset: 0;
    height: 100%;
    width: 100%;
    cursor: crosshair;
    touch-action: none;
  }

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
