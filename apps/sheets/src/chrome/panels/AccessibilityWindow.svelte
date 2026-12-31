<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Review › Check Accessibility (docs/spec/document-accessibility.md, Part E): Docs' list in a
     floating panel like the Watch Window's, which has its look; it follows the workbook by asking
     again, as that one does. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { SHEET_RULES, type SheetFinding } from '@gladoffice/sheets-core/accessibility'
  import { accessibilityText } from '@gladoffice/ui/svelte/accessibility-strings'
  import AccessibilityFindings from '@gladoffice/ui/svelte/AccessibilityFindings.svelte'
  import { formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
  import { getChrome } from '../context'

  const chrome = getChrome()
  const { actions } = chrome
  const opener = document.activeElement
  let closer: HTMLButtonElement
  function close(): void {
    actions.closeAccessibility()
    if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected)
      opener.focus()
    else actions.focusGrid()
  }

  let found = $state.raw<SheetFinding[] | null>(null)
  let open = true
  async function check(): Promise<void> {
    const now = await actions.accessibilityFindings()
    if (open && JSON.stringify(now) !== JSON.stringify(found)) found = now
  }
  onMount(() => {
    closer.focus()
    void check()
    const timer = setInterval(() => void check(), 800)
    return () => {
      open = false
      clearInterval(timer)
    }
  })

  const rows = $derived(
    found &&
      found.map(({ rule, sheetId, sheet, area, visualId }) => {
        const cell = area && formatAddress(area.startRow, area.startColumn)
        const at = area ?? { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 }
        return {
          rule,
          key: `${sheetId} ${visualId ?? cell}`,
          place: cell ? `${sheet}!${cell}` : sheet,
          show: () =>
            actions.jumpToRange(sheetId, {
              ...at,
              endRow: at.startRow,
              endColumn: at.startColumn,
            }),
          ...(visualId
            ? {
                setAlt: (value: { text: string } | { decorative: true }) => {
                  actions.setAltText(visualId, 'text' in value ? value.text.trim() : '')
                  void check()
                },
              }
            : {}),
        }
      }),
  )
</script>

<div
  class="watch-window accessibility-window"
  role="dialog"
  tabindex="-1"
  aria-label={accessibilityText(chrome.lang, 'title')}
  onkeydown={(event) => {
    if (event.key === 'Escape') close()
  }}
>
  <header>
    <span class="watch-title">{accessibilityText(chrome.lang, 'title')}</span>
    <button
      bind:this={closer}
      class="watch-close"
      data-command="panel.closeAccessibility"
      data-tip={chrome.t('appClose')}
      aria-label={chrome.t('appClose')}
      onclick={close}>✕</button
    >
  </header>
  <div class="watch-table-scroll">
    <AccessibilityFindings {rows} rules={SHEET_RULES} canEdit lang={chrome.lang} />
  </div>
</div>
