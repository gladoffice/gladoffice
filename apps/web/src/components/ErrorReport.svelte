<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copy error details and where to send them (docs/spec/quality.md, Bug reports). -->
<script lang="ts">
  import { t } from '../i18n/runtime.svelte'
  import {
    BUG_REPORT_EMAIL,
    BUG_REPORT_ISSUES,
    copyErrorDetails,
    type ShellError,
  } from '../lib/bug-report'

  let { error }: { error: () => ShellError } = $props()
</script>

<div class="error-report">
  <button class="quiet-button" onclick={() => void copyErrorDetails(error())}
    >{t('copyErrorDetails')}</button
  >
  <p>
    {t('errorReportWhere')}
    <a href={BUG_REPORT_ISSUES} target="_blank" rel="noopener noreferrer">{t('githubIssues')}</a>
    ·
    <a href="mailto:{BUG_REPORT_EMAIL}">{BUG_REPORT_EMAIL}</a>
  </p>
</div>

<style>
  .error-report {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
  }
  .error-report p {
    margin: 0;
    font-size: 0.875rem;
    color: var(--text-muted);
  }
</style>
