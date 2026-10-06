<!--
  @component
  Desktop close guard: Save / Don't save / Cancel, styled like the export dialog.
-->
<script lang="ts">
  import { on } from 'svelte/events'
  import { t } from '../../i18n'

  let { documentName, onSave, onDiscard, onCancel }: {
    documentName: string
    onSave(): void
    onDiscard(): void
    onCancel(): void
  } = $props()

  $effect(() => on(window, 'keydown', (event) => {
    if (event.key === 'Escape') onCancel()
  }))
</script>

<div class="export-dialog-backdrop">
  <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
  <section
    class="confirm-dialog"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="unsaved-dialog-title"
    aria-describedby="unsaved-dialog-body"
  >
    <h1 id="unsaved-dialog-title">{t('unsaved.title')}</h1>
    <p id="unsaved-dialog-body">{t('unsaved.body', { name: documentName })}</p>
    <footer class="confirm-dialog-footer">
      <button class="export-action-secondary" type="button" onclick={onCancel}>{t('unsaved.cancel')}</button>
      <div>
        <button class="export-action-secondary is-danger" type="button" onclick={onDiscard}>{t('unsaved.discard')}</button>
        <button class="export-action-primary" type="button" onclick={onSave} {@attach (button) => button.focus()}>{t('unsaved.save')}</button>
      </div>
    </footer>
  </section>
</div>
