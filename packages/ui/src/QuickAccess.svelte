<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Save, Undo and Redo right after File in every editor (docs/spec/shell.md, Quick access). -->
<script lang="ts">
  import { Redo2, Save, Undo2 } from 'lucide'
  import { IS_MAC, isLang, platformShortcuts } from '@gladoffice/i18n'
  import { FILE_MENU_LABELS } from './strings-file-menu'
  import Icon from './svelte/Icon.svelte'
  import './tokens.css'
  import './file-menu.css'

  let {
    lang,
    canSave = false,
    canUndo = false,
    canRedo = false,
    onSave,
    onUndo,
    onRedo,
    screenTips = false,
    separator = true,
  }: {
    lang: string
    canSave?: boolean
    canUndo?: boolean
    canRedo?: boolean
    onSave: () => void
    onUndo: () => void
    onRedo: () => void
    /** the editor shows ScreenTips (`installScreenTips`): the tip goes in data-tip, not title */
    screenTips?: boolean
    /** a divider after the group, where more controls follow it in the row */
    separator?: boolean
  } = $props()

  const language = $derived(isLang(lang) ? lang : 'en')
  const labels = $derived(FILE_MENU_LABELS[language])
  const buttons = $derived([
    { id: 'save', label: labels.save, keys: '⌘S', icon: Save, enabled: canSave, run: onSave },
    { id: 'undo', label: labels.undo, keys: '⌘Z', icon: Undo2, enabled: canUndo, run: onUndo },
    // Office's convention: ⇧⌘Z on macOS, Ctrl+Y elsewhere
    {
      id: 'redo',
      label: labels.redo,
      keys: IS_MAC ? '⇧⌘Z' : '⌘Y',
      icon: Redo2,
      enabled: canRedo,
      run: onRedo,
    },
  ])
</script>

<div class="gladoffice-quick-access" role="group">
  {#each buttons as button (button.keys)}
    {@const tip = `${button.label} (${platformShortcuts(button.keys, language)})`}
    <button
      type="button"
      class="gladoffice-quick-access-button"
      data-command={`quick.${button.id}`}
      aria-label={button.label}
      title={screenTips ? undefined : tip}
      data-tip={screenTips ? tip : undefined}
      disabled={!button.enabled}
      onmousedown={(event) => event.preventDefault()}
      onclick={() => button.run()}><Icon icon={button.icon} size={16} /></button
    >
  {/each}
  {#if separator}<span class="gladoffice-quick-access-separator" aria-hidden="true"></span>{/if}
</div>
