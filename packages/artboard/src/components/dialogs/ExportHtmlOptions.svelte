<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Sparkles } from 'lucide'
  import { t } from '../../i18n'
  import type { DocKind } from '../../types'
  import Icon from '../ui/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'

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
  <div class="option-row wide-gap">
    <span class="option-label">{t('Export as')}</span>
    <Segmented
      options={[
        { value: 'deck', label: t('Slides') },
        { value: 'site', label: t('Website') },
        { value: 'app', label: t('App') },
        { value: 'design', label: t('Pages') },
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
    <!-- .gladoffice-ai: hidden by the host until an AI provider is configured -->
    <button
      type="button"
      disabled={generating}
      onclick={onGenerate}
      title={t('Responsive HTML and CSS written by your AI provider, opened as code')}
      class="gladoffice-ai export-code"
    >
      <Icon icon={Sparkles} size={14} />
      {generating ? t('Generating code…') : t('Generate semantic code')}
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

  .option-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .option-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
  }
</style>
