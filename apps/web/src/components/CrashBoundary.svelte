<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  A part of the shell that fails to render is replaced by this panel; the rest of the
  page, the open editors among it, keeps running (docs/spec/quality.md, Bug reports).
-->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { errorDetails } from '@gladoffice/platform/error-report'
  import { t } from '../i18n/runtime.svelte'
  import ErrorReport from './ErrorReport.svelte'

  let { children, hidden = false }: { children: Snippet; hidden?: boolean } = $props()
</script>

<svelte:boundary onerror={(error) => console.error(error)}>
  {@render children()}
  {#snippet failed(error, reset)}
    <div class="crash-panel" role="alert" {hidden}>
      <h2>{t('crashTitle')}</h2>
      <p dir="auto">{errorDetails(error).message}</p>
      <p>{t('crashBody')}</p>
      <button class="primary-button" onclick={reset}>{t('tryAgain')}</button>
      <ErrorReport error={() => errorDetails(error)} />
    </div>
  {/snippet}
</svelte:boundary>

<style>
  .crash-panel:not([hidden]) {
    display: flex;
    height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px 16px;
    text-align: center;
    color: var(--text-muted);
  }
  .crash-panel h2 {
    margin: 0;
    color: var(--text);
    font-size: 20px;
  }
  .crash-panel p {
    max-width: 650px;
    margin: 0;
    line-height: 1.6;
  }
</style>
