<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { t } from '../../i18n'
  import type { DocKind } from '../../types'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { DEVELOPER, HTML_CAPTION, type Format, type FormatTile } from './export-formats'

  /** The Export dialog's format tiles, the formats for developers apart at the end */
  let {
    formats,
    format,
    kind,
    htmlChoice,
    exporting,
    onPick,
    onHtmlFormat,
  }: {
    formats: FormatTile[]
    /** the chosen format */
    format: Format
    /** what the HTML export becomes */
    kind: DocKind
    htmlChoice: 'folder' | 'single'
    exporting: boolean
    /** a tile was pressed */
    onPick: (format: Format) => void
    onHtmlFormat: (value: 'folder' | 'single') => void
  } = $props()
</script>

{#snippet tile(f: FormatTile)}
  {@const selected = format === f.id}
  <button
    type="button"
    title={t('Export as {format}', { format: t(f.title) })}
    aria-pressed={selected}
    data-export-format={f.id}
    data-command={f.id === 'docx' ? 'dialog.export.docx' : `export.${f.id}`}
    onclick={() => onPick(f.id)}
    class="format"
    class:selected
  >
    <div class="format-head">
      <Icon icon={f.icon} size={15} class="format-icon" />
      <span class="format-title">{t(f.title)}</span>
    </div>
    <div class="format-desc">
      {t(f.id === 'html' ? HTML_CAPTION[kind] : f.caption)}
    </div>
  </button>
  {#if f.id === 'html' && selected}
    <div class="wide">
      <Segmented
        options={[
          { value: 'folder' as const, label: t('Website folder (.zip)') },
          { value: 'single' as const, label: t('Single HTML file') },
        ]}
        value={htmlChoice}
        onChange={onHtmlFormat}
        disabled={exporting}
      />
    </div>
  {/if}
{/snippet}

<div class="formats">
  {#each formats.filter((f) => !DEVELOPER.includes(f.id)) as f (f.id)}
    {@render tile(f)}
  {/each}
</div>
{#if formats.some((f) => DEVELOPER.includes(f.id))}
  <!-- formats a first-time user cannot judge, apart at the end (docs/spec/video.md, 4) -->
  <div
    class="developer-formats"
    role="group"
    aria-labelledby="export-developers"
    data-developer-formats
  >
    <div id="export-developers" class="dev-title">
      {t('For developers')}
    </div>
    <div class="formats">
      {#each formats.filter((f) => DEVELOPER.includes(f.id)) as f (f.id)}
        {@render tile(f)}
      {/each}
    </div>
  </div>
{/if}

<style>
  .format {
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    padding: 0.75rem;
    text-align: start;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    border-color: var(--color-ink-200);
    transition-duration: 150ms;
  }

  .selected {
    border-color: var(--color-brand-500);
    background-color: color-mix(in oklab, var(--color-brand-50) 50%, transparent);
  }

  @media (hover: hover) {
    .format:not(.selected):hover {
      border-color: var(--color-ink-300);
    }
  }

  .format :global(.format-icon) {
    color: var(--color-ink-400);
  }

  .selected :global(.format-icon) {
    color: var(--color-brand-600);
  }

  .format-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .format-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-ink-900);
  }

  .format-desc {
    margin-top: 0.125rem;
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .wide {
    grid-column: span 2 / span 2;
  }

  .formats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .developer-formats {
    margin-top: 0.75rem;
  }

  .dev-title {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }
</style>
