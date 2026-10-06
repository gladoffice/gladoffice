<script lang="ts">
  import { t, translateMessage } from '../../i18n'
  import { toastState } from '../../store/reactive.svelte'
  import { useToastStore } from '../../store/toasts'
  import Icon from '../Icon.svelte'

  const messages = $derived(toastState.current.messages)
</script>

{#if messages.length > 0}
  <aside class="toast-list" aria-label={t('toast.notifications')}>
    {#each messages as message (message.id)}
      <div class="toast is-{message.tone}" role={message.tone === 'error' ? 'alert' : 'status'}>
        <span class="toast-mark" aria-hidden="true"><Icon name={message.tone === 'error' ? 'error' : message.tone === 'warning' ? 'warning' : 'info'} /></span>
        <span>{typeof message.message === 'string' ? message.message : translateMessage(message.message)}</span>
        <button type="button" aria-label={t('toast.dismiss')} title={t('toast.dismiss')} onclick={() => useToastStore.getState().dismiss(message.id)}><Icon name="close" /></button>
      </div>
    {/each}
  </aside>
{/if}
