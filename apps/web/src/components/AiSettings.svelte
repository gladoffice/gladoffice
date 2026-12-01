<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- AI settings at the top of the agent dock (docs/spec/shell.md, Agent dock › Settings):
     expanded while no provider is configured and on Home, else collapsed to its summary
     line (provider · model · whether the key is remembered). -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { AiPanelHandle } from '@gladoffice/ai-web'
  import { messageForError } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { activeTab } from '../lib/workspace.svelte'

  let {
    expanded,
    focusRequest = 0,
  }: {
    /** expanded now; the user's own collapse stays until this turns true again */
    expanded: boolean
    /** bumped to focus the provider menu once mounted, when expanded */
    focusRequest?: number
  } = $props()
  let panel = $state<HTMLElement>()
  let status = $state('')
  let handle = $state.raw<AiPanelHandle>()

  /**
   * The page's shared form rules (`@gladoffice/ui/form-controls.css`, loaded by main.ts) as
   * text: the panel lives in a shadow root, which the page's CSS does not reach (shell.md,
   * UI consistency).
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

  // Mounted with the dock and again when the language changes, keeping its open state.
  $effect(() => {
    const lang = currentLang()
    const container = panel
    if (!container) return
    // the Instructions section opens on the active tab's editor
    const editor = untrack(() => activeTab()?.kind)
    const open = untrack(() => handle?.open ?? expanded)
    let disposed = false
    let mounted: AiPanelHandle | undefined
    status = t('aiLoading')
    // Loaded on demand: the shell bundle never carries the AI client.
    import('@gladoffice/ai-web')
      .then(async ({ mountAiPanel }) => {
        if (disposed) return
        const next = await mountAiPanel(container, {
          lang,
          formStyles: formStyles(),
          open,
          ...(editor ? { editor } : {}),
          // a local agent's host: the desktop app's, else the browser extension's, loaded
          // with the page bridge's chunk on the first probe (docs/spec/ai-acp.md, Settings)
          agentHost: () => import('../page-bridge').then((bridge) => bridge.localAgentHost()),
        })
        if (disposed) return next.dispose()
        status = ''
        mounted = handle = next
      })
      .catch((error) => {
        if (!disposed) status = t('aiLoadFailed', { error: messageForError(error) })
      })
    return () => {
      disposed = true
      mounted?.dispose()
      container.replaceChildren()
    }
  })
  // expanding is the shell's; collapsing is the user's (a save keeps its message in view)
  $effect(() => {
    if (expanded) handle?.setOpen(true)
  })
  // the Instructions section follows the active tab's editor while the dock stays open
  $effect(() => {
    const editor = activeTab()?.kind
    handle?.setEditor(editor)
  })
  // Each request focuses once, when the settings are there (a remount does not take focus),
  // and only while the focus is still where it was when asked: the form loads after the
  // request, and the user may have moved on meanwhile.
  let seen = 0
  let focused = 0
  let owner: Element | null = null
  $effect(() => {
    const request = focusRequest
    if (request !== seen) {
      seen = request
      owner = document.activeElement
    }
    const current = handle
    if (!current || !request || request === focused) return
    focused = request
    if (current.open && document.activeElement === owner) current.focus()
  })
</script>

{#if status}<p class="agent-dock-settings-status" role="status">{status}</p>{/if}
<div id="ai-panel" class="agent-dock-settings" bind:this={panel}></div>

<style>
  .agent-dock-settings {
    font-size: 13px;
  }
  .agent-dock-settings-status {
    margin: 0;
    padding: var(--space-2) var(--space-4);
    color: var(--text-secondary);
  }
</style>
