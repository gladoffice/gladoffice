<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field, BASE14_OPTIONS, defaultScope, hexToRgba, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { Base14 } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { decorationOperation } from './decoration-operation.svelte';
  let { onClose }: { onClose: () => void } = $props();
  const document = watch(useDocumentStore);
  const operation = decorationOperation(() => onClose());
  const fileName = $derived(document.current.file?.name ?? '');
  let h = $state({ left: '', center: '', right: '' });
  let f = $state({ left: '', center: 'Page {page} of {total}', right: '' });
  let font: Base14 = $state('Helvetica');
  let size = $state(10);
  let color = $state('#000000');
  let margin = $state(36);
  let start = $state(1);
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const any = $derived([...Object.values(h), ...Object.values(f)].some((s) => s.trim()));
  const submit = () => {
    if (!pages?.length) return;
    void operation.submit((guard) =>
      decorationActions.headerFooter(
        {
          header: { ...h },
          footer: { ...f },
          margin,
          style: { font, size, color: hexToRgba(color) },
          pages,
          startNumber: start,
          file: fileName,
        },
        guard,
      ),
    );
  };
</script>

<Modal
  title={t('dialogs.headerFooter.title')}
  width="lg"
  description={t('dialogs.headerFooter.macros')}
  onClose={operation.close}
>
  <div class="flex flex-col gap-3">
    <div class="grid grid-cols-1 gap-2 min-[640px]:grid-cols-3">
      {#each [{ label: 'header', cells: h }, { label: 'footer', cells: f }] as row}
        {#each ['left', 'center', 'right'] as column}
          <label class={field}>
            <span class="mb-1 block">
              {t(`dialogs.headerFooter.${row.label}${column[0]!.toUpperCase()}${column.slice(1)}`)}
            </span>
            <input class={input} bind:value={row.cells[column as keyof typeof h]} />
          </label>
        {/each}
      {/each}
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
    <Button onclick={operation.close}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!any || !pages?.length || !operation.current || operation.pending}
      onclick={submit}
    >
      {t('common.apply')}
    </Button>
  </div>
</Modal>
