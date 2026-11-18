<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, hexToRgba, resolveScope } from './form';
  import DecorationStyleFields from './DecorationStyleFields.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { PageNumberPosition } from '@/engine/pdfium/decorations';
  import type { Base14 } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  import { decorationOperation } from './decoration-operation.svelte';
  let { onClose }: { onClose: () => void } = $props();
  const operation = decorationOperation(() => onClose());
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
  const submit = () => {
    if (!pages?.length || !format.trim()) return;
    void operation.submit((guard) =>
      decorationActions.pageNumbers(
        {
          position,
          format,
          start,
          margin,
          style: { font, size, color: hexToRgba(color) },
          pages,
        },
        guard,
      ),
    );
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

<Modal title={t('dialogs.pageNumbers.title')} width="md" onClose={operation.close}>
  <div class="pdf-fields">
    <div class="pdf-pair">
      <label class={field}>
        <span class="pdf-label">{t('dialogs.pageNumbers.position')}</span>
        <select class={input} bind:value={position}>
          {#each positions as option}
            <option value={option}>
              {t(`dialogs.pageNumbers.${option}`)}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="pdf-label">{t('dialogs.pageNumbers.format')}</span>
        <input list="page-number-formats" class={input} bind:value={format} />
        <datalist id="page-number-formats">
          {#each FORMATS as f (f)}
            <option value={f}></option>
          {/each}
        </datalist>
        <span class="pdf-hint">
          {t('dialogs.headerFooter.macros')}
        </span>
      </label>
    </div>
    <DecorationStyleFields bind:font bind:size bind:color bind:margin bind:start bind:scope />
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={operation.close}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!pages?.length || !operation.current || operation.pending}
      onclick={submit}
      testId="page-numbers-submit"
    >
      {t('common.apply')}
    </Button>
  </div>
</Modal>
