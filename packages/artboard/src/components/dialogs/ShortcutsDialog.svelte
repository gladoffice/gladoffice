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
  <div class="groups">
    {#each groups as g (g.title)}
      <div class="group">
        <h3 class="group-title">
          {t(g.title)}
        </h3>
        <dl class="keys">
          {#each g.rows as [keys, label] (keys)}
            <div class="key-row">
              <dt class="key-label">{t(label)}</dt>
              <dd class="key-value">
                <kbd class="key">
                  {t(keys)}
                </kbd>
              </dd>
            </div>
          {/each}
        </dl>
      </div>
    {/each}
  </div>
  <p class="mac-note">{t('On a Mac, use ⌘ for Ctrl and ⌥ for Alt.')}</p>
</Modal>

<style>
  .groups {
    display: grid;
    column-gap: 2rem;
    row-gap: 1.25rem;
  }

  @media (width >= 40rem) {
    .groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .group {
    min-width: 0;
  }

  .group-title {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .keys {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .key-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    column-gap: 0.75rem;
    row-gap: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .key-label {
    max-width: 100%;
    min-width: 0;
    color: var(--color-ink-700);
  }

  .key-value {
    margin-inline-start: auto;
    max-width: 100%;
    min-width: 0;
  }

  .key {
    display: inline-block;
    max-width: 100%;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-ink-50);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 10px;
    font-weight: 600;
    white-space: normal;
    color: var(--color-ink-600);
  }

  .mac-note {
    margin-top: 1.25rem;
    font-size: 11px;
    color: var(--color-ink-400);
  }
</style>
