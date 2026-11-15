<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    BUG_REPORT_EMAIL,
    BUG_REPORT_ISSUES,
    copyText,
    formatErrorReport,
    issueUrl,
    type ErrorReport,
  } from '@gladoffice/platform/error-report';
  import { lang, t, watch } from '@/web-svelte/reactive';
  import { uiStore } from '@/app/stores/uiStore';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  const ui = watch(uiStore);
  const error = $derived(ui.current.errorDialog);
  const clear = () => uiStore.getState().clearError();
  // docs/spec/quality.md, Bug reports: Report on GitHub opens a prefilled issue page, in
  // the click before anything awaits, and copies the same report for an email
  let copied = $state<boolean>();
  $effect(() => {
    if (!error) copied = undefined;
  });
  async function report() {
    if (!error) return;
    const details: ErrorReport = {
      version: import.meta.env.GLADOFFICE_VERSION ?? '',
      userAgent: navigator.userAgent,
      language: lang(),
      editor: 'pdf',
      message: `${error.title}: ${error.message}`,
    };
    window.open(issueUrl(details), '_blank', 'noopener,noreferrer');
    copied = await copyText(formatErrorReport(details));
  }
</script>

{#if error}
  <Modal onClose={clear} title={error.title} testId="error-dialog">
    <p class="message">{error.message}</p>
    <p class="report">
      {t('dialogs.error.reportWhere')}
      <a class="link" href={BUG_REPORT_ISSUES} target="_blank" rel="noopener noreferrer"
        >{t('dialogs.error.githubIssues')}</a
      >
      ·
      <a class="link" href="mailto:{BUG_REPORT_EMAIL}">{BUG_REPORT_EMAIL}</a>
    </p>
    {#if copied !== undefined}
      <p class="status" role="status">
        {copied ? t('dialogs.error.copied') : t('dialogs.error.copyFailed')}
      </p>
    {/if}
    <div class="actions">
      <Button onclick={() => void report()} testId="error-dialog-copy"
        >{t('dialogs.error.copyDetails')}</Button
      >
      <Button variant="primary" onclick={clear}>{t('common.ok')}</Button>
    </div>
  </Modal>
{/if}

<style>
  .message {
    font-size: 13px;
    color: var(--text);
  }

  .report {
    margin-top: 0.75rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .link {
    text-decoration-line: underline;
  }

  .status {
    margin-top: 0.5rem;
    font-size: 12px;
    color: var(--text);
  }

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
