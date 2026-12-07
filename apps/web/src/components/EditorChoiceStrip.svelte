<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The editor choice for a format two editors open, above its editor (docs/spec/editors.md). -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { EditorKind } from '@gladoffice/platform'
  import { icon } from '../icons'
  import { editorChoiceFor } from '../file-kind'
  import { t } from '../i18n/runtime.svelte'
  import { reopenIn, type Tab } from '../lib/workspace.svelte'

  let { tab }: { tab: Tab } = $props()
  // the format as opened: Sheets keeps a CSV as a workbook once it has autosaved
  const opened = $derived(tab.source ?? tab.file ?? tab.seed)
  const choice = $derived(opened ? editorChoiceFor(opened.name) : undefined)
  const other = $derived(choice?.editors.find((kind) => kind !== tab.kind))
  const shown = $derived(!!choice && !!other && choice.editors.includes(tab.kind))
  let closed = $state(false)

  // what the strip says, per format and editor; the button names the other editor
  const NOW = {
    markdown: { code: 'markdownAsSource', docs: 'markdownAsDocument' },
    delimited: { sheets: 'delimitedAsTable', code: 'delimitedAsText' },
  } as const
  const SWITCH = {
    markdown: { code: 'markdownEditSource', docs: 'markdownEditDocument' },
    delimited: { sheets: 'delimitedEditTable', code: 'delimitedEditText' },
  } as const
  const label = (table: Record<string, string>, kind: EditorKind | undefined) =>
    kind ? (table[kind] as Parameters<typeof t>[0] | undefined) : undefined
  // the strip is Markdown's and CSV's; every format with a choice has File › Open with
  const strip = (id: string): id is keyof typeof NOW => Object.hasOwn(NOW, id)
  const now = $derived(choice && strip(choice.id) ? label(NOW[choice.id], tab.kind) : undefined)
  const action = $derived(choice && strip(choice.id) ? label(SWITCH[choice.id], other) : undefined)
</script>

{#if shown && other && choice && now && action && !closed}
  <div
    class="import-strip"
    role="region"
    aria-label={t('editorChoiceLabel')}
    data-editor-strip={choice.id}
  >
    <div class="import-strip-row">
      <span class="import-strip-icon" aria-hidden="true">{@html trustedHtml(icon('info'))}</span>
      <p>{t(now)}</p>
      <button
        class="quiet-button"
        data-command="panel.editor-choice"
        onclick={() => void reopenIn(tab, other)}>{t(action)}</button
      >
      <button
        class="icon-button"
        data-command="panel.editor-choice-dismiss"
        aria-label={t('dismiss')}
        onclick={() => (closed = true)}>{@html trustedHtml(icon('close'))}</button
      >
    </div>
  </div>
{/if}
