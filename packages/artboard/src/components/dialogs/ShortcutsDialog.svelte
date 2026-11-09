<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { IS_MAC } from '@gladoffice/i18n'
  import { t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import { editor } from '../../store/editorStore.svelte'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'

  type Group = { title: string; rows: [string, string][] }

  /** "?" — the keyboard cheat sheet */
  const SHORTCUT_GROUPS: Group[] = [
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
        ['V', 'Select tool (put the pen down)'],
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
        ['Ctrl+0', 'Fit width & height'],
        ['Ctrl+Alt+0', 'Fit width'],
        ['Ctrl+Alt+1', 'Reset zoom to 100%'],
        ['Ctrl+Alt+P', 'Present'],
        ['Ctrl+K', 'All commands'],
        ['?', 'This list'],
      ],
    },
  ]

  /** a deck adds its keys, as PowerPoint has them on this system (docs/spec/editors.md):
   *  the show, and on Windows and Linux Ctrl+Enter for the next placeholder */
  const PRESENT: Group = {
    title: 'Present',
    rows: IS_MAC
      ? [
          ['F5 / Ctrl+Shift+Enter', 'From beginning'],
          ['Shift+F5 / Ctrl+Enter', 'From current slide'],
        ]
      : [
          ['F5', 'From beginning'],
          ['Shift+F5', 'From current slide'],
        ],
  }
  /** a website adds auto layout's keys (docs/spec/editors.md, Auto layout and breakpoints) */
  const AUTO_LAYOUT: Group = {
    title: 'Auto layout',
    rows: [
      ['Shift+A', 'Add auto layout'],
      ['← ↑ → ↓', 'Move earlier or later in auto layout'],
    ],
  }
  const groups = $derived(
    resolveKind(editor.doc) !== 'deck'
      ? resolveKind(editor.doc) === 'site'
        ? [...SHORTCUT_GROUPS, AUTO_LAYOUT]
        : SHORTCUT_GROUPS
      : [
          ...SHORTCUT_GROUPS.map((g) =>
            g.title === 'Edit' && !IS_MAC
              ? { ...g, rows: [...g.rows, ['Ctrl+Enter', 'Next placeholder'] as [string, string]] }
              : g,
          ),
          PRESENT,
        ],
  )
</script>

<Modal
  open={ui.dialog === 'shortcuts'}
  onClose={() => (ui.dialog = null)}
  title={t('Keyboard shortcuts')}
  width={640}
>
  <div class="grid gap-x-8 gap-y-5 sm:grid-cols-2">
    {#each groups as g (g.title)}
      <div class="min-w-0">
        <h3 class="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">
          {t(g.title)}
        </h3>
        <dl class="flex flex-col gap-1">
          {#each g.rows as [keys, label] (keys)}
            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
              <dt class="min-w-0 max-w-full text-ink-700">{t(label)}</dt>
              <dd class="ms-auto min-w-0 max-w-full">
                <kbd
                  class="inline-block max-w-full whitespace-normal rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600"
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
