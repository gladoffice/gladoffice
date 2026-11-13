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
    <p class="text-[13px] text-slate-700">{error.message}</p>
    <p class="mt-3 text-[12px] text-slate-500">
      {t('dialogs.error.reportWhere')}
      <a class="underline" href={BUG_REPORT_ISSUES} target="_blank" rel="noopener noreferrer"
        >{t('dialogs.error.githubIssues')}</a
      >
      ·
      <a class="underline" href="mailto:{BUG_REPORT_EMAIL}">{BUG_REPORT_EMAIL}</a>
    </p>
    {#if copied !== undefined}
      <p class="mt-2 text-[12px] text-slate-700" role="status">
        {copied ? t('dialogs.error.copied') : t('dialogs.error.copyFailed')}
      </p>
    {/if}
    <div class="mt-4 flex flex-wrap justify-end gap-2">
      <Button onclick={() => void report()} testId="error-dialog-copy"
        >{t('dialogs.error.copyDetails')}</Button
      >
      <Button variant="primary" onclick={clear}>{t('common.ok')}</Button>
    </div>
  </Modal>
{/if}
