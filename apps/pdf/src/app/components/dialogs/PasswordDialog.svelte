<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { useUiStore } from '@/app/stores/uiStore';
  import { openFile } from '@/app/hooks/useFileActions';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  const ui = watch(useUiStore);
  const prompt = $derived(ui.current.passwordPrompt);
  const cancel = () => useUiStore.getState().setPasswordPrompt(null);
  let passwordInput = $state<HTMLInputElement>();
</script>

{#if prompt}
  {#key `${prompt.file.name}:${prompt.wrong ? 'retry' : 'first'}`}
    <Modal
      onClose={cancel}
      title={t('dialogs.password.title')}
      description={t('dialogs.password.body', { name: prompt.file.name })}
      testId="password-dialog"
    >
      <form
        onsubmit={(e) => {
          e.preventDefault();
          if (passwordInput!.value) void openFile(prompt.file, passwordInput!.value);
        }}
      >
        <label class="block text-[12px] text-slate-600">
          {t('dialogs.password.label')}
          <!-- svelte-ignore a11y_autofocus -->
          <input
            bind:this={passwordInput}
            autofocus
            type="password"
            data-testid="password-input"
            class="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        {#if prompt.wrong}
          <p class="mt-2 text-[12px] text-red-600">
            {t('dialogs.password.wrong')}
          </p>
        {/if}
        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <Button onclick={cancel}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" testId="password-submit">
            {t('dialogs.password.open')}
          </Button>
        </div>
      </form>
    </Modal>
  {/key}
{/if}
