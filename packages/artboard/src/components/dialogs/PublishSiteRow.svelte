<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { canPublishSite } from '@gladoffice/platform/publish-site'
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'

  /** The Export dialog's row for a website (docs/spec/publish-site.md, 1) */
  let { disabled }: { disabled: boolean } = $props()
</script>

<div class="publish">
  {#if canPublishSite()}
    <button
      type="button"
      {disabled}
      data-command="export.publish"
      onclick={() => (ui.dialog = 'publish-site')}>{t('Publish…')}</button
    >
  {:else}
    <p data-publish-desktop>
      {t('The desktop app can publish the website straight to Cloudflare.')}
    </p>
  {/if}
</div>

<style>
  .publish {
    margin-top: 0.75rem;
  }

  button {
    width: 100%;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.75rem;
    padding: 0.5rem 0.75rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--color-ink-800);
  }

  @media (hover: hover) {
    button:hover:not(:disabled) {
      border-color: var(--color-ink-300);
    }
  }

  p {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--color-ink-600);
  }
</style>
