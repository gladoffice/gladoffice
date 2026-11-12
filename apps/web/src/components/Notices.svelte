<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { notices, dismiss, noticeText } from '../lib/notices.svelte'
  import { copyErrorDetails } from '../lib/bug-report'
  import { activeTab } from '../lib/workspace.svelte'
</script>

<div id="notices" class="notices" aria-live="polite">
  {#each notices as notice (notice.id)}
    <div class="notice" class:notice-error={notice.error} role={notice.error ? 'alert' : 'status'}>
      <span>{noticeText(notice.message)}</span>
      {#each notice.actions as action, index (index)}
        {#if 'href' in action}
          <a
            class="quiet-button"
            href={action.href}
            target="_blank"
            rel="noopener noreferrer"
            onclick={() => dismiss(notice.id)}>{noticeText(action.label)}</a
          >
        {:else}
          <button
            class="quiet-button"
            onclick={() => {
              action.run()
              dismiss(notice.id)
            }}>{noticeText(action.label)}</button
          >
        {/if}
      {/each}
      {#if notice.error}
        <!-- docs/spec/quality.md, Bug reports -->
        <button
          class="quiet-button"
          onclick={() =>
            void copyErrorDetails({
              editor: activeTab()?.kind,
              message: noticeText(notice.message),
            })}>{t('copyErrorDetails')}</button
        >
      {/if}
      <button class="icon-button" aria-label={t('dismiss')} onclick={() => dismiss(notice.id)}
        >{@html trustedHtml(icon('close'))}</button
      >
    </div>
  {/each}
</div>

<style>
  /* a link action looks like the button actions beside it */
  a.quiet-button {
    color: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  a.quiet-button:focus-visible {
    outline: 2px solid var(--gladoffice-focus);
    outline-offset: 3px;
  }
</style>
