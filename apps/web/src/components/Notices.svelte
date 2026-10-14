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
      {#each notice.actions as action, index (index)}
        <button
          class="quiet-button"
          onclick={() => {
            action.run()
            dismiss(notice.id)
          }}>{noticeText(action.label)}</button
        >
      {/each}
      <button class="icon-button" aria-label={t('dismiss')} onclick={() => dismiss(notice.id)}
        >{@html icon('close')}</button
      >
    </div>
  {/each}
</div>
