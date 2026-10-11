<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { notices, dismiss, noticeText } from '../lib/notices.svelte'
</script>

<div id="notices" class="notices" aria-live="polite">
  {#each notices as notice (notice.id)}
    <div class="notice" class:notice-error={notice.error} role={notice.error ? 'alert' : 'status'}>
      <span>{noticeText(notice.message)}</span>
      {#if notice.action}
        <button
          class="quiet-button"
          onclick={() => {
            notice.action!.run()
            dismiss(notice.id)
          }}>{noticeText(notice.action.label)}</button
        >
      {/if}
      <button class="icon-button" aria-label={t('dismiss')} onclick={() => dismiss(notice.id)}
        >{@html icon('close')}</button
      >
    </div>
  {/each}
</div>
