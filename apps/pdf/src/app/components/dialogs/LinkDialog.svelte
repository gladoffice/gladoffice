<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { addLink, type Rect } from '@/engine/pdfium/links';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { documentStore } from '@/app/stores/documentStore';
  let {
    onClose,
    payload,
  }: {
    onClose: () => void;
    payload?: Record<string, unknown>;
  } = $props();
  const document = watch(documentStore);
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
    await runDocumentOp('link', (doc) => {
      addLink(doc, index, bounds, target);
    });
    onClose();
  };
</script>

<Modal title={t('dialogs.link.title')} testId="link-dialog" {onClose}>
  <div class="column">
    <label class="label">
      <input type="radio" name="link" value="uri" bind:group={kind} class="radio-input" />
      {t('dialogs.link.web')}
    </label>
    {#if kind === 'uri'}
      <label class={field}>
        <span class="text">{t('dialogs.link.url')}</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          {@attach (input) => input.focus()}
          autofocus
          data-testid="link-url"
          class={input}
          bind:value={uri}
        />
      </label>
    {/if}
    <label class="label">
      <input type="radio" name="link" value="page" bind:group={kind} class="radio-input" />
      {t('dialogs.link.page')}
    </label>
    {#if kind === 'page'}
      <label class={field}>
        <span class="text">{t('dialogs.link.pageNumber')}</span>
        <NumberInput
          min={1}
          max={pageCount}
          bind:value={() => page, (n) => (page = Math.round(n))}
        />
      </label>
    {/if}
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit} testId="link-submit">
      {t('dialogs.link.submit')}
    </Button>
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .radio-input {
    height: 0.875rem;
    width: 0.875rem;
  }

  .text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
