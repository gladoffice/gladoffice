<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field, defaultScope, hexToRgba, resolveScope } from './form';
  import DecorationStyleFields from './DecorationStyleFields.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { Base14 } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  import { documentStore } from '@/app/stores/documentStore';
  import { decorationOperation } from './decoration-operation.svelte';
  let { onClose }: { onClose: () => void } = $props();
  const document = watch(documentStore);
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
  <div class="pdf-fields">
    <div class="cells">
      {#each [{ label: 'header', cells: h }, { label: 'footer', cells: f }] as row}
        {#each ['left', 'center', 'right'] as column}
          <label class={field}>
            <span class="pdf-label">
              {t(`dialogs.headerFooter.${row.label}${column[0]!.toUpperCase()}${column.slice(1)}`)}
            </span>
            <input class={input} bind:value={row.cells[column as keyof typeof h]} />
          </label>
        {/each}
      {/each}
    </div>
    <DecorationStyleFields bind:font bind:size bind:color bind:margin bind:start bind:scope />
  </div>
  <div class="gladoffice-dialog-actions">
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

<style>
  .cells {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (width >= 640px) {
    .cells {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
</style>
