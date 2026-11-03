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
    class="flex flex-col gap-3 text-sm"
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
    <label class="flex flex-col gap-1.5">
      <span class="text-ink-700">{t('Embed code')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea
        class="h-32 w-full resize-y rounded border border-ink-200 bg-surface px-2 py-1.5 font-mono text-xs text-ink-800"
        data-embed-code
        spellcheck="false"
        autofocus
        aria-invalid={error ? 'true' : undefined}
        aria-describedby="artboard-embed-hint"
        placeholder={'<iframe src="https://…"></iframe>'}
        bind:value={code}
        oninput={() => (error = null)}></textarea>
    </label>
    <p id="artboard-embed-hint" class="text-xs text-ink-500" data-embed-hint>
      {t('On the video, map or post page choose Share › Embed and paste the code here.')}
    </p>
    {#if error}
      <p class="text-xs font-semibold text-danger" role="alert" data-embed-error={error}>
        {t(MESSAGES[error])}
      </p>
    {/if}
    <p class="text-xs text-ink-400">
      {t(
        'Embedded content loads from its site only when you press Preview, and in the exported site.',
      )}
    </p>
    <div class="mt-1 flex justify-end gap-2">
      <button
        type="button"
        class="cursor-pointer rounded-lg px-3 py-1.5 text-ink-600 hover:bg-ink-100"
        onclick={onClose}>{t('Cancel')}</button
      >
      <button
        type="submit"
        data-embed-insert
        class="cursor-pointer rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-on-brand hover:bg-brand-700"
        >{t('Insert')}</button
      >
    </div>
  </form>
</Modal>
