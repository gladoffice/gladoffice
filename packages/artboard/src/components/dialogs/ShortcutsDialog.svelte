<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { t } from '../../i18n'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'

  /** "?" — the keyboard cheat sheet */
  const SHORTCUT_GROUPS: { title: string; rows: [string, string][] }[] = [
    {
      title: 'Insert',
      rows: [
        ['T', 'Add text'],
        ['R', 'Add rectangle'],
        ['C', 'Add circle'],
        ['L', 'Add line'],
      ],
    },
    {
      title: 'Edit',
      rows: [
        ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
        ['Ctrl+C / Ctrl+X / Ctrl+V', 'Copy / cut / paste'],
        ['Ctrl+D', 'Duplicate'],
        ['Alt + drag', 'Duplicate while moving'],
        ['Ctrl+Alt+C / Ctrl+Alt+V', 'Copy style / paste style'],
        ['Del', 'Delete'],
        ['Ctrl+A', 'Select all'],
        ['Ctrl+G / Ctrl+Shift+G', 'Group / ungroup'],
        ['Double-click', 'Edit text, crop image, fill photo frame'],
        ['Esc', 'Deselect / finish editing'],
      ],
    },
    {
      title: 'Arrange',
      rows: [
        ['← ↑ → ↓', 'Nudge 1px'],
        ['Shift + arrows', 'Nudge 10px'],
        ['Shift + drag', 'Move along one axis'],
        ['Ctrl + drag', 'Move without snapping'],
        ['Ctrl+] / Ctrl+[', 'Bring forward / send backward'],
        ['Ctrl+Shift+] / Ctrl+Shift+[', 'Bring to front / send to back'],
      ],
    },
    {
      title: 'View',
      rows: [
        ['Ctrl + scroll / pinch', 'Zoom'],
        ['Space + drag / two fingers', 'Pan'],
        ['Ctrl+= / Ctrl+-', 'Zoom in / out'],
        ['Ctrl+0', 'Fit page to screen'],
        ['Ctrl+Alt+P', 'Present'],
        ['Ctrl+K', 'All commands'],
        ['?', 'This list'],
      ],
    },
  ]
</script>

<Modal
  open={ui.dialog === 'shortcuts'}
  onClose={() => (ui.dialog = null)}
  title={t('Keyboard shortcuts')}
  width={640}
>
  <div class="grid gap-x-8 gap-y-5 sm:grid-cols-2">
    {#each SHORTCUT_GROUPS as g (g.title)}
      <div>
        <h3 class="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">
          {t(g.title)}
        </h3>
        <dl class="flex flex-col gap-1">
          {#each g.rows as [keys, label] (keys)}
            <div class="flex items-center justify-between gap-3 text-xs">
              <dt class="text-ink-700">{t(label)}</dt>
              <dd>
                <kbd
                  class="whitespace-nowrap rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600"
                >
                  {t(keys)}
                </kbd>
              </dd>
            </div>
          {/each}
        </dl>
      </div>
    {/each}
  </div>
  <p class="mt-5 text-[11px] text-ink-400">{t('On a Mac, use ⌘ for Ctrl and ⌥ for Alt.')}</p>
</Modal>
