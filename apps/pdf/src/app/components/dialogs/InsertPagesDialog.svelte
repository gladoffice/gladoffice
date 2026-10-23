<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { A4, LETTER } from '@/engine/pdfium/create';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { pageActions } from '@/app/document/pageActions';
  import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
  import { parsePageRanges } from '@/engine/pdfium/pages';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import NumberInput from './NumberInput.svelte';
  import { field, input } from './form';

  let { onClose }: { onClose: () => void } = $props();
  const document = watch(useDocumentStore);
  const view = watch(useViewStore);
  const pageCount = $derived(document.current.pages.length);
  const currentPage = $derived(view.current.currentPage);
  const currentInfo = $derived(document.current.pages[currentPage]);
  let source = $state<'blank' | 'file'>('blank');
  let position = $state('after');
  let at = $state(useViewStore.getState().currentPage + 1);
  let count = $state(1);
  let size = $state('current');
  let file = $state.raw<OpenedFile | null>(null);
  let range = $state('');
  const insertIndex = $derived(
    position === 'start'
      ? 0
      : position === 'end'
        ? pageCount
        : position === 'before'
          ? currentPage
          : position === 'after'
            ? currentPage + 1
            : Math.max(0, Math.min(pageCount, at - 1)),
  );
  const pick = async () => {
    const [picked] = await getPlatform().openFiles({ filters: [PDF_FILTER] });
    if (picked) file = picked;
  };
  const submit = async () => {
    if (source === 'blank') {
      const dims =
        size === 'a4'
          ? A4
          : size === 'letter'
            ? LETTER
            : currentInfo
              ? { width: currentInfo.width, height: currentInfo.height }
              : A4;
      await pageActions.insertBlank(insertIndex, count, dims);
    } else if (file) {
      const indices = range.trim()
        ? (parsePageRanges(range, Number.MAX_SAFE_INTEGER) ?? undefined)
        : undefined;
      await pageActions.insertFromFile(insertIndex, file, indices);
    }
    onClose();
  };
</script>

<Modal {onClose} title={t('dialogs.insert.title')} width="md" testId="insert-dialog">
  <div class="flex flex-col gap-3">
    <div class="flex gap-4">
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="radio" name="src" value="blank" bind:group={source} class="h-3.5 w-3.5" />
        {t('dialogs.insert.blank')}
      </label>
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="radio" name="src" value="file" bind:group={source} class="h-3.5 w-3.5" />
        {t('dialogs.insert.fromFile')}
      </label>
    </div>
    {#if source === 'blank'}
      <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.insert.count')} </span>
          <NumberInput
            bind:value={
              () => count,
              (n) => {
                count = Math.max(1, Math.round(n));
              }
            }
            min={1}
            max={500}
            data-testid="insert-count"
          />
        </label>
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.insert.size')} </span>
          <select class={input} bind:value={size}>
            <option value="current">{t('dialogs.insert.sizeCurrent')} </option>
            <option value="a4">A4</option>
            <option value="letter">US Letter</option>
          </select>
        </label>
      </div>
    {:else}
      <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.insert.file')} </span>
          <div class="flex gap-2">
            <input
              class={input}
              readonly
              value={file?.name ?? ''}
              placeholder={t('dialogs.insert.noFile')}
            />
            <Button onclick={pick}>{t('common.browse')}</Button>
          </div>
        </label>
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.insert.sourcePages')} </span>
          <input class={input} bind:value={range} placeholder={t('dialogs.insert.allPages')} />
          <span class="mt-1 block text-[11px] text-slate-400">
            {t('dialogs.scope.rangePlaceholder')}
          </span>
        </label>
      </div>
    {/if}
    <label class={field}>
      <span class="mb-1 block">{t('dialogs.insert.position')} </span>
      <div class="flex flex-wrap gap-x-4 gap-y-1">
        {#each [{ value: 'start', label: t('dialogs.insert.atStart') }, { value: 'before', label: t( 'dialogs.insert.beforeCurrent', { page: currentPage + 1 } ) }, { value: 'after', label: t( 'dialogs.insert.afterCurrent', { page: currentPage + 1 } ) }, { value: 'end', label: t('dialogs.insert.atEnd') }] as option (option.value)}
          <label class="flex items-center gap-2 text-[13px] text-slate-700">
            <input
              type="radio"
              name="pos"
              value={option.value}
              bind:group={position}
              class="h-3.5 w-3.5"
            />
            {option.label}
          </label>
        {/each}
        <span class="flex items-center gap-2">
          <label class="flex items-center gap-2 text-[13px] text-slate-700">
            <input type="radio" name="pos" value="at" bind:group={position} class="h-3.5 w-3.5" />
            {t('dialogs.insert.beforePage')}
          </label>
          <NumberInput
            bind:value={at}
            min={1}
            max={pageCount + 1}
            class="w-16"
            disabled={position !== 'at'}
          />
        </span>
      </div>
    </label>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      onclick={submit}
      disabled={source === 'file' && !file}
      testId="insert-submit"
    >
      {t('dialogs.insert.submit')}
    </Button>
  </div>
</Modal>
