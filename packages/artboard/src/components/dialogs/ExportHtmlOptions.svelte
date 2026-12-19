<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import type { DocKind } from '../../types'
  import Segmented from '../ui/Segmented.svelte'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'

  /** The Export dialog's HTML options: what the export becomes, and Generate semantic code */
  let {
    kind = $bindable(),
    htmlChoice,
    canGenerate,
    generating,
    onGenerate,
  }: {
    kind: DocKind
    htmlChoice: 'folder' | 'single'
    /** whether the user's AI provider can rebuild the design as code */
    canGenerate: boolean
    generating: boolean
    onGenerate: () => void
  } = $props()
</script>

<div class="html-options">
  <div class="artboard-option-row wide-gap">
    <span class="artboard-option-label">{t('Export as')}</span>
    <Segmented
      options={[
        { value: 'deck', label: t('Slides'), command: 'dialog.export-html.Slides' },
        { value: 'site', label: t('Website'), command: 'dialog.export-html.Website' },
        { value: 'app', label: t('App'), command: 'dialog.export-html.App' },
        { value: 'design', label: t('Pages'), command: 'dialog.export-html.Pages' },
      ]}
      value={kind}
      onChange={(k) => (kind = k)}
    />
  </div>
  {#if htmlChoice === 'folder'}<p class="note">
      {t(
        'A zip with HTML files, images, design tokens and a README — open index.html, or hand it to a developer or AI agent to build from.',
      )}
    </p>{/if}
  {#if canGenerate && (kind === 'site' || kind === 'app')}
    <!-- .gladoffice-ai: hidden by the host until an AI provider is configured;
         .gladoffice-ai-direct: and while it is a local agent (it calls the provider itself) -->
    <button
      type="button"
      disabled={generating}
      onclick={onGenerate}
      title={t('Responsive HTML and CSS written by your AI provider, opened as code')}
      class="gladoffice-ai gladoffice-ai-direct export-code"
    >
      {generating ? t('Generating code…') : t('Generate semantic code')}{#await loadAiMark()}<span
          style="display:inline-block;width:14px"
          aria-hidden="true"
        ></span>{:then { default: AiMark }}<AiMark
          lang={locale.current}
        />{:catch}<!-- no mark -->{/await}
    </button>
  {/if}
</div>

<style>
  .html-options {
    margin-top: 1rem;
  }

  .html-options > :global(:not(:last-child)) {
    margin-block-start: 0;
    margin-block-end: 0.5rem;
  }

  .wide-gap {
    gap: 0.75rem;
  }

  .note {
    font-size: 11px;
    line-height: 1.625;
    color: var(--color-ink-400);
  }

  .export-code {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-brand-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-brand-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .export-code:hover {
      background-color: var(--color-brand-50);
    }
  }
</style>
