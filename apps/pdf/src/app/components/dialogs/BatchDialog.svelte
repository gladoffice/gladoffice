<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { getPlatform, type OpenedFile } from '@/platform';
  import {
    batchArchive,
    processBatch,
    type BatchRecord,
    type BatchResult,
    type BatchStep,
  } from '@/engine/batch';
  import { encodeJpegInBrowser } from '@/app/document/jpegEncoder';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import NumberInput from './NumberInput.svelte';
  import { field, input } from './form';

  const ORDER = ['rotate', 'watermark', 'bates', 'flatten', 'compress'] as const;
  let { onClose }: { onClose: () => void } = $props();
  let files = $state.raw<OpenedFile[]>([]);
  let passwords = $state<string[]>([]);
  let enabled = $state<string[]>(['rotate']);
  let turns = $state('1');
  let watermark = $state('DRAFT');
  let start = $state(1);
  let digits = $state(6);
  let prefix = $state('');
  let maxDpi = $state('150');
  let allowSigned = $state(false);
  let running = $state(false);
  let exporting = $state(false);
  let progress = $state('');
  let error = $state('');
  let records = $state.raw<BatchRecord[]>([]);
  let result = $state.raw<BatchResult>();
  let abort: AbortController | null = null;
  let alive = true;
  $effect(() => () => {
    alive = false;
    abort?.abort();
  });
  const pick = async () => {
    try {
      const chosen = await getPlatform().openFiles({
        multiple: true,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (chosen.length) {
        files = chosen;
        passwords = chosen.map(() => '');
        records = [];
        result = undefined;
      }
    } catch (e) {
      error = String(e);
    }
  };
  const run = async () => {
    if (running) return;
    const controller = new AbortController();
    abort = controller;
    running = true;
    error = '';
    result = undefined;
    records = [];
    const steps: BatchStep[] = [];
    for (const kind of ORDER)
      if (enabled.includes(kind)) {
        if (kind === 'rotate') steps.push({ kind, turns: Number(turns) as 1 | 2 | 3 });
        else if (kind === 'watermark') steps.push({ kind, text: watermark });
        else if (kind === 'bates')
          steps.push({
            kind,
            options: {
              start,
              digits,
              prefix,
              suffix: '',
              position: 'bottom-right',
              margin: 24,
              style: { font: 'Helvetica', size: 10, color: { r: 0, g: 0, b: 0, a: 255 } },
            },
          });
        else if (kind === 'compress')
          steps.push({ kind, maxDpi: Number(maxDpi), jpegQuality: 80, removeMetadata: false });
        else steps.push({ kind });
      }
    try {
      const completed = await processBatch(
        files.map((f, i) => ({ name: f.name, bytes: f.bytes, password: passwords[i] })),
        steps,
        {
          signal: controller.signal,
          allowSigned,
          encodeJpeg: encodeJpegInBrowser,
          onProgress: (items, current, total, page, pages) => {
            if (alive) {
              records = items;
              progress = `${current} / ${total}${page ? ` · ${t('compare.page')} ${page} / ${pages}` : ''}`;
            }
          },
        },
      );
      if (alive) {
        result = completed;
        records = completed.records;
      }
    } catch (e) {
      if (alive) error = String(e);
    } finally {
      if (alive) running = false;
    }
  };
  const download = async () => {
    if (!result || exporting) return;
    exporting = true;
    error = '';
    try {
      await getPlatform().saveAs('processed-pdfs.zip', await batchArchive(result), [
        { name: 'ZIP', extensions: ['zip'] },
      ]);
    } catch (e) {
      if (alive) error = String(e);
    } finally {
      if (alive) exporting = false;
    }
  };
  const move = (index: number, delta: number) => {
    const next = [...files],
      pass = [...passwords];
    [next[index], next[index + delta]] = [next[index + delta]!, next[index]!];
    [pass[index], pass[index + delta]] = [pass[index + delta]!, pass[index]!];
    files = next;
    passwords = pass;
    result = undefined;
    records = [];
  };
</script>

<Modal {onClose} title={t('batch.title')} width="lg" testId="batch-dialog">
  <div class="space-y-3">
    <p class="text-[12px] text-slate-600">{t('batch.help')}</p>
    <Button disabled={running} onclick={pick} testId="batch-choose">{t('batch.choose')}</Button>
    <div class="max-h-44 space-y-1 overflow-auto">
      {#each files as f, i}
        <div class="flex items-center gap-2 text-[12px]">
          <span class="min-w-0 flex-1 truncate" title={f.name}>{i + 1}. {f.name} </span>
          <input
            class={[input, 'max-w-36']}
            type="password"
            aria-label={`${t('batch.password')} ${i + 1}`}
            placeholder={t('batch.password')}
            disabled={running}
            bind:value={passwords[i]}
          />
          <button
            type="button"
            aria-label={`${t('batch.moveUp')} ${i + 1}`}
            disabled={running || i === 0}
            onclick={() => move(i, -1)}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={`${t('batch.moveDown')} ${i + 1}`}
            disabled={running || i === files.length - 1}
            onclick={() => move(i, 1)}
          >
            ↓
          </button>
          {#if records[i]}
            <span
              title={records[i]!.error}
              class={records[i]!.status === 'failed' ? 'text-red-700' : 'text-slate-600'}
            >
              {t(`batch.${records[i]!.status}`)}{records[i]!.error && `: ${records[i]!.error}`}
            </span>
          {/if}
        </div>
      {/each}
    </div>
    <fieldset disabled={running} class="space-y-2 rounded border p-3">
      <legend class="px-1 text-[12px]">{t('batch.operations')} </legend>
      {#each ORDER as kind (kind)}
        <div class="space-y-2">
          <label class="flex items-center gap-2 text-[13px] text-slate-700">
            <input
              type="checkbox"
              class="h-3.5 w-3.5"
              checked={enabled.includes(kind)}
              onchange={(e) => {
                enabled = e.currentTarget.checked
                  ? [...enabled, kind]
                  : enabled.filter((v) => v !== kind);
                result = undefined;
              }}
              data-testid={`batch-${kind}`}
            />
            {t(`batch.${kind}`)}
          </label>
          {#if enabled.includes(kind) && kind === 'rotate'}
            <select class={input} bind:value={turns}>
              <option value="1">90°</option>
              <option value="2">180°</option>
              <option value="3">270°</option>
            </select>
          {/if}
          {#if enabled.includes(kind) && kind === 'watermark'}
            <input class={input} aria-label={t('batch.watermark')} bind:value={watermark} />{/if}
          {#if enabled.includes(kind) && kind === 'bates'}
            <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
              <label class={field}>
                <span class="mb-1 block">{t('bates.start')} </span>
                <NumberInput bind:value={start} min={0} step={1} />
              </label>
              <label class={field}>
                <span class="mb-1 block">{t('bates.digits')} </span>
                <NumberInput bind:value={digits} min={1} max={15} />
              </label>
            </div>
            <label class={field}>
              <span class="mb-1 block">{t('bates.prefix')} </span>
              <input class={input} bind:value={prefix} />
            </label>
          {/if}
          {#if enabled.includes(kind) && kind === 'compress'}
            <select class={input} bind:value={maxDpi}>
              {#each ['96', '150', '300'] as v}
                <option value={v}>{v} DPI</option>
              {/each}
            </select>
          {/if}
        </div>
      {/each}
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="checkbox" bind:checked={allowSigned} class="h-3.5 w-3.5" />
        {t('batch.allowSigned')}
      </label>
    </fieldset>
    {#if progress}
      <p role="status" class="text-[12px]">{progress}</p>
    {/if}
    {#if error}
      <p role="alert" class="text-[12px] text-red-700">{error}</p>
    {/if}
    {#if result}
      <p class="text-[12px]">
        {t('batch.result', {
          count: records.filter((r) => r.status === 'done').length,
          total: records.length,
        })}
      </p>
    {/if}
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.close')}</Button>
    {#if running}
      <Button onclick={() => abort?.abort()}>{t('common.cancel')}</Button>
    {:else}
      <Button
        variant="primary"
        disabled={!files.length || !enabled.length || exporting}
        onclick={run}
        testId="batch-run"
      >
        {t('batch.run')}
      </Button>
    {/if}
    {#if result}
      <Button disabled={exporting} onclick={download} testId="batch-download">
        {t('batch.download')}
      </Button>
    {/if}
  </div>
</Modal>
