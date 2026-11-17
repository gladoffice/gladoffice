<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import Modal from '../ui/Modal.svelte'
  import {
    isEmbedError,
    parseEmbedCode,
    type EmbedError,
    type ParsedEmbed,
  } from '../../embed/embed'

  /**
   * Insert › Embed (docs/spec/editors.md, Embeds): the embed code any site gives, checked
   * before it is inserted. Nothing loads here.
   */
  let {
    open,
    onClose,
    onInsert,
  }: { open: boolean; onClose: () => void; onInsert: (embed: ParsedEmbed) => void } = $props()

  /** an embed code's shape; not translated */
  const PLACEHOLDER = '<iframe src="https://…"></iframe>'
  let code = $state('')
  let error = $state<EmbedError | null>(null)

  const MESSAGES: Record<EmbedError, string> = {
    empty: 'Paste the embed code first.',
    url: 'That is a link, not an embed code. On the page choose Share › Embed and copy the code it shows.',
    insecure: 'The embed code must load from an https address.',
    unknown: 'This is not an embed code. Paste an <iframe> or a <script> code from Share › Embed.',
    'too-long': 'This embed code is too long.',
  }

  $effect(() => {
    if (!open) {
      code = ''
      error = null
    }
  })
</script>

<Modal {open} {onClose} title={t('Embed')} width={480}>
  <form
    class="embed-dialog"
    data-embed-dialog
    onsubmit={(e) => {
      e.preventDefault()
      const parsed = parseEmbedCode(code)
      if (isEmbedError(parsed)) {
        error = parsed.error
        return
      }
      onInsert(parsed)
      onClose()
    }}
  >
    <label class="field">
      <span class="field-label">{t('Embed code')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea
        class="embed-code"
        data-embed-code
        data-command="dialog.embed.code"
        spellcheck="false"
        autofocus
        aria-invalid={error ? 'true' : undefined}
        aria-describedby="artboard-embed-hint"
        placeholder={PLACEHOLDER}
        bind:value={code}
        oninput={() => (error = null)}></textarea>
    </label>
    <p id="artboard-embed-hint" class="embed-hint" data-embed-hint>
      {t('On the video, map or post page choose Share › Embed and paste the code here.')}
    </p>
    {#if error}
      <p class="embed-error" role="alert" data-embed-error={error}>
        {t(MESSAGES[error])}
      </p>
    {/if}
    <p class="embed-note">
      {t(
        'Embedded content loads from its site only when you press Preview, and in the exported site.',
      )}
    </p>
    <div class="actions">
      <button type="button" class="cancel" onclick={onClose} data-command="dialog.embed.Cancel"
        >{t('Cancel')}</button
      >
      <button type="submit" data-embed-insert class="embed-insert">{t('Insert')}</button>
    </div>
  </form>
</Modal>

<style>
  .embed-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .field-label {
    color: var(--color-ink-700);
  }

  .embed-code {
    height: 8rem;
    width: 100%;
    resize: vertical;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-family:
      ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New',
      monospace;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-800);
  }

  .embed-hint {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .embed-error {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-danger);
  }

  .embed-note {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .actions {
    margin-top: 0.25rem;
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .cancel {
    cursor: pointer;
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    color: var(--color-ink-600);
  }

  @media (hover: hover) {
    .cancel:hover {
      background-color: var(--color-ink-100);
    }
  }

  .embed-insert {
    cursor: pointer;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .embed-insert:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
