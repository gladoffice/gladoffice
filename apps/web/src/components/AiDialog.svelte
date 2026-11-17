<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { icon } from '../icons'
  import { messageForError } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { activeTab } from '../lib/workspace.svelte'

  let { open = $bindable(false) }: { open: boolean } = $props()
  let dialog = $state<HTMLDialogElement>()
  let panel = $state<HTMLElement>()
  let status = $state('')

  $effect(() => {
    if (open && dialog && !dialog.open) dialog.showModal()
  })

  /**
   * The page's shared form rules (`@gladoffice/ui/form-controls.css`, loaded with the shell's
   * dialogs) as text: the panel lives in a shadow root, which the page's CSS does not reach
   * (shell.md, UI consistency).
   */
  function formStyles(): string {
    const rules: string[] = []
    for (const sheet of document.styleSheets) {
      let list: CSSRuleList
      try {
        list = sheet.cssRules
      } catch {
        continue // another origin's sheet
      }
      for (const rule of list)
        if (rule.cssText.includes('.gladoffice-form')) rules.push(rule.cssText)
    }
    return rules.join('\n')
  }

  // The panel is mounted while the dialog is open and again when the language changes.
  $effect(() => {
    const lang = currentLang()
    const container = panel
    if (!open || !container) return
    // the Instructions section opens on the active tab's editor
    const editor = untrack(() => activeTab()?.kind)
    let disposed = false
    let dispose: (() => void) | undefined
    status = t('aiLoading')
    // Loaded on demand: the shell bundle never carries the AI client.
    import('@gladoffice/ai-web')
      .then(async ({ mountAiPanel }) => {
        if (disposed) return
        status = ''
        const handle = await mountAiPanel(container, {
          lang,
          formStyles: formStyles(),
          ...(editor ? { editor } : {}),
        })
        if (disposed) handle.dispose()
        else dispose = () => handle.dispose()
      })
      .catch((error) => {
        if (!disposed) status = t('aiLoadFailed', { error: messageForError(error) })
      })
    return () => {
      disposed = true
      dispose?.()
      container.replaceChildren()
    }
  })
</script>

<dialog
  id="ai-dialog"
  class="shell-dialog ai-dialog"
  bind:this={dialog}
  onclose={() => (open = false)}
>
  <div class="ai-dialog-heading">
    <h2>{t('aiDialogTitle')}</h2>
    <button
      id="ai-close"
      class="icon-button"
      aria-label={t('closeAiSettings')}
      onclick={() => dialog?.close()}>{@html trustedHtml(icon('close'))}</button
    >
  </div>
  {#if status}<p class="ai-status">{status}</p>{/if}
  <div id="ai-panel" bind:this={panel}></div>
</dialog>
