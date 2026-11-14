<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { protectActions } from '@/app/protect/protectActions';
  import { uiStore } from '@/app/stores/uiStore';
  let {
    onClose,
    payload,
  }: {
    onClose: () => void;
    payload?: Record<string, unknown>;
  } = $props();
  let name = $state('');
  let email = $state('');
  let org = $state('');
  let password = $state('');
  let confirm = $state('');
  let years = $state(5);
  const ready = $derived(name.trim().length > 0 && password.length > 0 && password === confirm);
  const submit = async () => {
    const next = payload;
    const id = await protectActions.createId({
      name: name.trim(),
      email: email.trim() || undefined,
      organization: org.trim() || undefined,
      password,
      years,
    });
    if (id) {
      uiStore.getState().toast('success', t('dialogs.createId.done', { name: id.subject }));
      onClose();
      // Return to the Sign dialog when we came from there.
      if (next?.then === 'sign')
        uiStore
          .getState()
          .openDialog('sign', next.signPayload as Record<string, unknown> | undefined);
    }
  };
</script>

<Modal
  title={t('dialogs.createId.title')}
  description={t('dialogs.createId.body')}
  testId="create-id-dialog"
  {onClose}
>
  <form
    class="form"
    onsubmit={(e) => {
      e.preventDefault();
      if (ready) void submit();
    }}
  >
    <label class={field}>
      <span class="caption">{t('dialogs.createId.name')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input autofocus data-testid="create-id-name" class={input} bind:value={name} />
    </label>
    <div class="pair">
      <label class={[field, 'cell']}>
        <span class="caption">{t('dialogs.createId.email')}</span>
        <input type="email" class={input} bind:value={email} />
      </label>
      <label class={[field, 'cell']}>
        <span class="caption">{t('dialogs.createId.organization')}</span>
        <input class={input} bind:value={org} />
      </label>
    </div>
    <div class="pair">
      <label class={[field, 'cell']}>
        <span class="caption">{t('dialogs.createId.password')}</span>
        <input
          type="password"
          data-testid="create-id-password"
          class={input}
          bind:value={password}
        />
      </label>
      <label class={[field, 'cell']}>
        <span class="caption">{t('dialogs.createId.confirm')}</span>
        <input type="password" data-testid="create-id-confirm" class={input} bind:value={confirm} />
      </label>
    </div>
    {#if confirm && password !== confirm}
      <p class="mismatch">{t('dialogs.protect.mismatch')}</p>
    {/if}
    <label class={field}>
      <span class="caption">{t('dialogs.createId.validity')}</span>
      <NumberInput min={1} max={20} bind:value={() => years, (n) => (years = Math.round(n))} />
    </label>
    <p class="hint">{t('dialogs.createId.selfSignedNote')}</p>
    <div class="actions">
      <Button onclick={onClose}>{t('common.cancel')}</Button>
      <Button type="submit" variant="primary" disabled={!ready} testId="create-id-submit">
        {t('dialogs.createId.submit')}
      </Button>
    </div>
  </form>
</Modal>

<style>
  /* flex: 1 from the old classes; no effect in the grid, kept for identical computed styles */
  .cell {
    flex: 1;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .caption {
    margin-bottom: 0.25rem;
    display: block;
  }

  .pair {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.75rem;
  }

  @media (width >= 480px) {
    .pair {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .mismatch {
    font-size: 12px;
    color: var(--danger);
  }

  .hint {
    font-size: 12px;
    color: var(--text-muted);
  }

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
