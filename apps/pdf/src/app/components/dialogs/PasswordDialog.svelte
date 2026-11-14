<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { uiStore } from '@/app/stores/uiStore';
  import { openFile } from '@/app/hooks/fileActions';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  const ui = watch(uiStore);
  const prompt = $derived(ui.current.passwordPrompt);
  const cancel = () => uiStore.getState().setPasswordPrompt(null);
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
        <label class="label">
          {t('dialogs.password.label')}
          <!-- svelte-ignore a11y_autofocus -->
          <input
            bind:this={passwordInput}
            autofocus
            type="password"
            data-testid="password-input"
            class="password-input"
          />
        </label>
        {#if prompt.wrong}
          <p class="text">
            {t('dialogs.password.wrong')}
          </p>
        {/if}
        <div class="row">
          <Button onclick={cancel}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" testId="password-submit">
            {t('dialogs.password.open')}
          </Button>
        </div>
      </form>
    </Modal>
  {/key}
{/if}

<style>
  .label {
    display: block;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .password-input {
    margin-top: 0.25rem;
    display: block;
    width: 100%;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: var(--text-sm);
    line-height: calc(1.25 / 0.875);
  }

  .text {
    margin-top: 0.5rem;
    font-size: 12px;
    color: var(--danger);
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
