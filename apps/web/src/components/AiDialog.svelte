<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { messageForError } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { activeTab } from '../lib/workspace.svelte'
  import { platform } from '@gladoffice/platform'

  let { open = $bindable(false) }: { open: boolean } = $props()
  let dialog = $state<HTMLDialogElement>()
  let panel = $state<HTMLElement>()
  let status = $state('')

  $effect(() => {
    if (open && dialog && !dialog.open) dialog.showModal()
  })

  /**
   * The page's shared form rules (`@gladoffice/ui/form-controls.css`, loaded by main.ts)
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
          // a local agent's host: the desktop app's, else the browser extension's, loaded
          // with the page bridge's chunk on the first probe (docs/spec/ai-acp.md, Settings)
          agentHost: () =>
            platform.agentHost ??
            (platform.app
              ? undefined
              : import('../page-bridge').then((bridge) => bridge.extensionAgentHost())),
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
  class="shell-dialog gladoffice-dialog ai-dialog"
  bind:this={dialog}
  onclose={() => (open = false)}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title">{t('aiDialogTitle')}</h2>
    <button
      data-close
      id="ai-close"
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('closeAiSettings')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  {#if status}<p class="ai-status">{status}</p>{/if}
  <div id="ai-panel" bind:this={panel}></div>
</dialog>
