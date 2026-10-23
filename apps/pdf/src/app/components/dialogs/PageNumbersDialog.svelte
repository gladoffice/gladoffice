<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, BASE14_OPTIONS, defaultScope, hexToRgba, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { PageNumberPosition } from '@/engine/pdfium/decorations';
  import type { Base14 } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  let { onClose }: { onClose: () => void } = $props();
  const FORMATS = [
    '{page}',
    'Page {page}',
    'Page {page} of {total}',
    '{page} / {total}',
    '- {page} -',
  ];
  let position: PageNumberPosition = $state('bottom-center');
  let format = $state(FORMATS[0]!);
  let start = $state(1);
  let margin = $state(30);
  let font: Base14 = $state('Helvetica');
  let size = $state(10);
  let color = $state('#000000');
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages?.length || !format.trim()) return;
    await decorationActions.pageNumbers({
      position,
      format,
      start,
      margin,
      style: { font, size, color: hexToRgba(color) },
      pages,
    });
    onClose();
  };
  const positions = [
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ];
</script>

<Modal title={t('dialogs.pageNumbers.title')} width="md" {onClose}>
  <div class="flex flex-col gap-3">
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.pageNumbers.position')}</span>
        <select class={input} bind:value={position}>
          {#each positions as option}
            <option value={option}>
              {t(`dialogs.pageNumbers.${option}`)}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.pageNumbers.format')}</span>
        <input list="page-number-formats" class={input} bind:value={format} />
        <datalist id="page-number-formats">
          {#each FORMATS as f (f)}
            <option value={f}></option>
          {/each}
        </datalist>
        <span class="mt-1 block text-[11px] text-slate-400">
          {t('dialogs.headerFooter.macros')}
        </span>
      </label>
    </div>
    <div class="grid grid-cols-2 gap-2 min-[640px]:grid-cols-5">
      <label class={[field, 'min-[640px]:col-span-2']}>
        <span class="mb-1 block">{t('dialogs.text.font')}</span>
        <select class={input} bind:value={font}>
          {#each BASE14_OPTIONS as option (option.value)}
            <option value={option.value}>
              {option.label}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.text.size')}</span>
        <NumberInput min={4} max={72} bind:value={size} />
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.text.color')}</span>
        <input
          type="color"
          bind:value={color}
          class="h-7 w-14 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
        />
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.headerFooter.margin')}</span>
        <NumberInput min={0} max={200} bind:value={margin} />
      </label>
    </div>
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.headerFooter.start')}</span>
        <NumberInput min={0} bind:value={() => start, (n) => (start = Math.round(n))} />
      </label>
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!pages?.length}
      onclick={submit}
      testId="page-numbers-submit"
    >
      {t('common.apply')}
    </Button>
  </div>
</Modal>
