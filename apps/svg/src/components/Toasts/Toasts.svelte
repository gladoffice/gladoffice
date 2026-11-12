<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import Icon from '../Icon.svelte'
  const editor = getEditor()
  const { t, translateMessage } = editor

  const messages = $derived(editor.toasts.messages)
</script>

{#if messages.length > 0}
  <aside class="toast-list" aria-label={t('toast.notifications')}>
    {#each messages as message (message.id)}
      <div class="toast is-{message.tone}" role={message.tone === 'error' ? 'alert' : 'status'}>
        <span class="toast-mark" aria-hidden="true"
          ><Icon
            name={message.tone === 'error'
              ? 'error'
              : message.tone === 'warning'
                ? 'warning'
                : 'info'}
          /></span
        >
        <span
          >{typeof message.message === 'string'
            ? message.message
            : translateMessage(message.message)}</span
        >
        <button
          type="button"
          aria-label={t('toast.dismiss')}
          title={t('toast.dismiss')}
          onclick={() => editor.toasts.dismiss(message.id)}><Icon name="close" /></button
        >
      </div>
    {/each}
  </aside>
{/if}
