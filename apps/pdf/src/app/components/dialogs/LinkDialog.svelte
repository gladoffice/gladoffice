<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { untrack } from 'svelte';
  import { t } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { addLink, type Rect } from '@/engine/pdfium/links';
  import { onPages } from '@/app/document/edits';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { documentStore } from '@/app/stores/documentStore';
  let {
    onClose,
    payload,
  }: {
    onClose: () => void;
    payload?: Record<string, unknown>;
  } = $props();
  const done = whileMounted(() => onClose());
  const document = documentStore;
  const pageCount = $derived(document.current.pages.length);
  const pageIndex = $derived((payload?.pageIndex as number | undefined) ?? 0);
  const rect = $derived(payload?.rect as Rect | undefined);
  let kind: 'uri' | 'page' = $state('uri');
  let uri = $state('https://');
  let page = $state(untrack(() => Math.min(pageCount, pageIndex + 2)));
  const ready = $derived(
    !!rect && (kind === 'uri' ? /^\w+:/.test(uri) : page >= 1 && page <= pageCount),
  );
  const submit = async () => {
    if (!rect) return;
    const index = pageIndex,
      bounds = rect;
    const target = kind === 'uri' ? { uri: uri.trim() } : { pageIndex: page - 1 };
    const added = await runDocumentOp(`link: ${onPages([index])}`, (doc) => {
      addLink(doc, index, bounds, target);
    });
    if (added) done();
  };
</script>

<Modal title={t('dialogs.link.title')} testId="link-dialog" {onClose}>
  <div class="pdf-fields">
    <label class="choice">
      <input
        type="radio"
        name="link"
        value="uri"
        bind:group={kind}
        class="radio"
        data-command="dialog.link.uri"
      />
      {t('dialogs.link.web')}
    </label>
    {#if kind === 'uri'}
      <label class={field}>
        <span class="pdf-label">{t('dialogs.link.url')}</span>
        <input
          {@attach (input) => input.focus()}
          data-autofocus
          data-testid="link-url"
          data-command="dialog.link.url"
          class={input}
          bind:value={uri}
        />
      </label>
    {/if}
    <label class="choice">
      <input
        type="radio"
        name="link"
        value="page"
        bind:group={kind}
        class="radio"
        data-command="dialog.link.page"
      />
      {t('dialogs.link.page')}
    </label>
    {#if kind === 'page'}
      <label class={field}>
        <span class="pdf-label">{t('dialogs.link.pageNumber')}</span>
        <NumberInput
          min={1}
          max={pageCount}
          bind:value={() => page, (n) => (page = Math.round(n))}
        />
      </label>
    {/if}
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit} testId="link-submit" command="dialog.link">
      {t('dialogs.link.submit')}
    </Button>
  </div>
</Modal>

<style>
  .choice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .radio {
    height: 0.875rem;
    width: 0.875rem;
  }
</style>
