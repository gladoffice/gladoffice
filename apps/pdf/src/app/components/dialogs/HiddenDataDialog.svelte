<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { t } from '@/web-svelte/reactive';
  import { errorMessage } from '@/app/error-message';
  import {
    inspectHiddenData,
    removeHiddenData,
    type Inspected,
  } from '@/app/protect/hidden-data';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';

  let { onClose }: { onClose: () => void } = $props();
  const LABELS = {
    properties: 'dialogs.properties.title',
    comments: 'panels.comments',
    attachments: 'panels.attachments',
    'form-data': 'dialogs.hiddenData.forms',
    scripts: 'dialogs.hiddenData.scripts',
    tags: 'dialogs.hiddenData.tags',
    other: 'dialogs.hiddenData.other',
  } as const;
  const done = whileMounted(() => onClose());
  let inspected = $state.raw<Inspected>();
  let refused = $state('');
  onMount(() => {
    void inspectHiddenData().then(
      (found) => {
        if (found) inspected = found;
        else done();
      },
      (error: unknown) => {
        refused = errorMessage(error);
      },
    );
  });
  const submit = async () => {
    if (!inspected || !(await removeHiddenData(inspected))) return;
    showToast(t('protect.hiddenDataRemoved'), 'success');
    done();
  };
</script>

<Modal
  title={t('ribbon.protect.hiddenData')}
  description={refused ||
    (inspected
      ? t(inspected.found.length ? 'dialogs.hiddenData.found' : 'dialogs.hiddenData.none')
      : t('status.working'))}
  testId="hidden-data-dialog"
  {onClose}
>
  {#if inspected}
    {#if inspected.found.length}
      <ul>
        {#each inspected.found as { id, count, items } (id)}
          <li data-category={id}>
            {t(LABELS[id])} ({count})
            {#if id === 'other'}<small>{items.join(', ')}</small>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <p>{t('dialogs.hiddenData.stays')}</p>
  {/if}
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t(refused ? 'common.close' : 'common.cancel')}</Button>
    {#if !refused}
      <Button
        variant="danger"
        disabled={!inspected}
        onclick={submit}
        testId="hidden-data-submit"
        command="dialog.hiddenData.remove"
      >
        {t('common.remove')}
      </Button>
    {/if}
  </div>
</Modal>

<style>
  ul {
    margin: 0;
    padding-inline-start: 1.25rem;
    font-size: 13px;
    color: var(--text);
  }

  small {
    display: block;
    overflow-wrap: anywhere;
    color: var(--text-muted);
  }

  p {
    margin: 0;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
