<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { field, input } from './form';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { getPlatform } from '@/platform';
  import { openGeneratedFile } from '@/app/hooks/useFileActions';
  let { onClose }: { onClose: () => void } = $props();
  let source = $state('');
  let name = $state('document.html');
  let size: 'a4' | 'letter' = $state('a4');
  let margin = $state(36);
  let busy = $state(false);
  let progress = $state('');
  let error = $state('');
  let abort: AbortController | null = null;
  let alive = true;
  $effect(() => () => {
    alive = false;
    abort?.abort();
  });
  const choose = async () => {
    try {
      const [file] = await getPlatform().openFiles({
        filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
      });
      if (file) {
        if (file.bytes.length > 5 * 1024 * 1024) throw new Error(t('html.tooLarge'));
        source = new TextDecoder('utf-8', { fatal: true }).decode(file.bytes);
        name = file.name;
        error = '';
      }
    } catch (e) {
      error = String(e);
    }
  };
  const convert = async () => {
    if (busy) return;
    const html = source,
      pageSize = size,
      pageMargin = margin,
      fileName = name;
    const controller = new AbortController();
    abort = controller;
    busy = true;
    error = '';
    try {
      const { htmlToPdf } = await import('@/engine/convert/html');
      const bytes = await htmlToPdf(html, {
        pageSize,
        margin: pageMargin,
        signal: controller.signal,
        onProgress: (p, total) => (progress = `${p} / ${total}`),
      });
      controller.signal.throwIfAborted();
      // The generated PDF opens in its own shell tab.
      onClose();
      openGeneratedFile({ name: fileName.replace(/\.html?$/i, '') + '.pdf', bytes });
    } catch (e) {
      if (alive && !controller.signal.aborted) error = String(e);
    } finally {
      if (alive) busy = false;
    }
  };
</script>

<Modal title={t('html.title')} width="lg" testId="html-dialog" {onClose}>
  <div class="space-y-3">
    <p class="text-[12px] text-slate-600">{t('html.help')}</p>
    <Button disabled={busy} onclick={choose}>{t('html.choose')}</Button>
    <label class={field}>
      <span class="mb-1 block">{t('html.source')}</span>
      <textarea
        class="h-52 w-full rounded border p-2 font-mono text-[12px]"
        data-testid="html-source"
        disabled={busy}
        spellcheck={false}
        bind:value={source}></textarea>
    </label>
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class={field}>
        <span class="mb-1 block">{t('html.pageSize')}</span>
        <select class={input} disabled={busy} bind:value={size}>
          <option value="a4">A4</option>
          <option value="letter">Letter</option>
        </select>
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('html.margin')}</span>
        <NumberInput min={0} max={140} disabled={busy} bind:value={margin} />
      </label>
    </div>
    {#if error}
      <p role="alert" class="text-[12px] text-red-700">{error}</p>
    {/if}
    {#if busy}
      <p role="status">{t('status.working')} {progress}</p>
    {/if}
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={busy || !source.trim()}
      onclick={convert}
      testId="html-convert"
    >
      {t('html.convert')}
    </Button>
  </div>
</Modal>
