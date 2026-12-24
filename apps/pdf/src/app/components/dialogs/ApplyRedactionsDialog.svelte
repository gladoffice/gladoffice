<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import './form.css';
  import { t } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { protectActions } from '@/app/protect/protectActions';
  import { placesText } from '@/engine/pdfium/text-places';
  const PLACES = {
    bookmarks: 'panels.bookmarks',
    properties: 'dialogs.properties.title',
    attachments: 'panels.attachments',
  } as const;
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  const count = protectActions.redactionCount();
  let rasterize = $state(false);
  const submit = async () => {
    const redacted = await protectActions.applyRedactions(rasterize);
    if (!redacted) return;
    const { places, pictures, removed } = redacted;
    const page = (number: number) => t('view.pageLabel', { page: number });
    const { found, unsearched } = placesText(places, (place, file) =>
      typeof place === 'number' ? page(place) : file || t(PLACES[place]),
    );
    const items = removed.map((what) => (typeof what === 'number' ? page(what) : `"${what}"`));
    const notes = [
      pictures.length && t('dialogs.applyRedactions.pictures', { pages: pictures.join(', ') }),
      items.length && t('dialogs.applyRedactions.removed', { items: items.join(', ') }),
      found && t('dialogs.applyRedactions.elsewhere', { places: found }),
      unsearched && t('dialogs.applyRedactions.unsearched', { places: unsearched }),
    ].filter(Boolean);
    const message = [t('dialogs.applyRedactions.done', { count }), notes.join('; ')];
    showToast(message.join(' ').trim(), notes.length ? 'info' : 'success');
    done();
  };
</script>

<Modal
  title={t('dialogs.applyRedactions.title')}
  description={count
    ? t('dialogs.applyRedactions.body', { count })
    : t('dialogs.applyRedactions.none')}
  testId="apply-redactions-dialog"
  {onClose}
>
  {#if count > 0}
    <div class="options">
      <p class="warning">
        {t('dialogs.applyRedactions.warning')}
      </p>
      <label class="option">
        <input
          type="checkbox"
          bind:checked={rasterize}
          data-testid="redact-rasterize"
          class="checkbox"
        />
        {t('dialogs.applyRedactions.rasterize')}
      </label>
      <p class="hint">{t('dialogs.applyRedactions.rasterizeHint')}</p>
    </div>
  {/if}
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="danger"
      disabled={count === 0}
      onclick={submit}
      testId="apply-redactions-submit"
    >
      {t('dialogs.applyRedactions.submit')}
    </Button>
  </div>
</Modal>

<style>
  .options {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .warning {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-amber-300);
    background-color: var(--color-amber-50);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 12px;
    color: var(--color-amber-900);
  }

  .option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .checkbox {
    height: 0.875rem;
    width: 0.875rem;
  }

  .hint {
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
