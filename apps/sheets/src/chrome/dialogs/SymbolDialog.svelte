<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Insert > Symbol, minimal: a tabbed grid of common special characters. A click
     appends the symbol to the active cell and keeps the dialog open, so several
     can go in a row; Close dismisses it. -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { getChrome } from '../context'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  const SYMBOL_CATEGORIES: readonly {
    readonly labelKey: SheetsKey
    readonly symbols: readonly string[]
  }[] = [
    {
      labelKey: 'dlgSymbolCatCurrency',
      symbols: [
        '€',
        '£',
        '¥',
        '¢',
        '₩',
        '₽',
        '₹',
        '©',
        '®',
        '™',
        '§',
        '¶',
        '†',
        '‡',
        '•',
        '…',
        '°',
        '‰',
        '№',
        '¿',
      ],
    },
    {
      labelKey: 'dlgSymbolCatMath',
      symbols: [
        '±',
        '×',
        '÷',
        '≠',
        '≈',
        '≤',
        '≥',
        '∞',
        '√',
        '∑',
        '∏',
        '∫',
        '∂',
        '∆',
        'π',
        'µ',
        '∈',
        '∉',
        '⊂',
        '⊃',
        '∩',
        '∪',
        '∀',
        '∃',
        '∅',
        '∝',
        '∴',
        '∵',
        '⊥',
        '∥',
      ],
    },
    {
      labelKey: 'dlgSymbolCatArrows',
      symbols: [
        '←',
        '→',
        '↑',
        '↓',
        '↔',
        '↕',
        '⇐',
        '⇒',
        '⇑',
        '⇓',
        '⇔',
        '↗',
        '↘',
        '↙',
        '↖',
        '↩',
        '↪',
        '⇄',
        '⇅',
        '↦',
      ],
    },
    {
      labelKey: 'dlgSymbolCatGreek',
      symbols: [
        'α',
        'β',
        'γ',
        'δ',
        'ε',
        'ζ',
        'η',
        'θ',
        'λ',
        'μ',
        'π',
        'ρ',
        'σ',
        'τ',
        'φ',
        'χ',
        'ψ',
        'ω',
        'Α',
        'Β',
        'Γ',
        'Δ',
        'Θ',
        'Λ',
        'Σ',
        'Φ',
        'Ω',
      ],
    },
    {
      labelKey: 'dlgSymbolCatMisc',
      symbols: [
        '★',
        '☆',
        '●',
        '○',
        '◆',
        '◇',
        '■',
        '□',
        '▲',
        '△',
        '▼',
        '▽',
        '✓',
        '✗',
        '☑',
        '☐',
        '♠',
        '♣',
        '♥',
        '♦',
        '♪',
        '♫',
        '☀',
        '☁',
        '☂',
        '☎',
      ],
    },
  ]

  const chrome = getChrome()
  const t = $derived(chrome.t)
  let categoryIndex = $state(0)
  const active = $derived(SYMBOL_CATEGORIES[categoryIndex])
</script>

<Dialog label={t('dlgSymbolTitle')} onClose={chrome.closeDialog} title={t('dlgSymbolTitle')}>
  <div class="dialog-tabs" role="tablist" aria-label={t('dlgSymbolTitle')} {@attach tabList}>
    {#each SYMBOL_CATEGORIES as candidate, index (candidate.labelKey)}
      <button
        role="tab"
        aria-selected={index === categoryIndex}
        class:active={index === categoryIndex}
        onclick={() => (categoryIndex = index)}>{t(candidate.labelKey)}</button
      >
    {/each}
  </div>
  <section class="dialog-body">
    <div class="symbol-grid">
      {#each active?.symbols ?? [] as symbol (symbol)}
        <button
          type="button"
          data-tip={t('dlgSymbolInsertHint', { symbol })}
          onclick={() => chrome.actions.insertSymbol(symbol)}>{symbol}</button
        >
      {/each}
    </div>
    <p class="dialog-note">{t('dlgSymbolNote')}</p>
  </section>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgClose')}</button>
  </div>
</Dialog>
