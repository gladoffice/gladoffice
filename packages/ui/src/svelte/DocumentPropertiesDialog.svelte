<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- File › Document properties… (docs/spec/font-embedding.md, 2): one dialog frame for every
     editor that has it (Docs, the artboard; Sheets later). It holds sections, each a heading
     and the host's content (Fonts now; Info later), with OK and Cancel: OK calls every
     section's `commit`, Cancel and Escape commit nothing. Each host gives the sections in its
     own strings and loads this on use, never in its first open. -->
<script module lang="ts">
  import type { Snippet } from 'svelte'

  /** One section of the dialog. */
  export interface DocumentPropertiesSection {
    /** the section's `data-section`, for tests */
    id: string
    /** its heading, in the host's language */
    label: string
    content: Snippet
    /** stores the section's changes; called on OK only */
    commit?: () => void
  }
</script>

<script lang="ts">
  import { dialogFrameStyles } from '../dialog-frame-styles'
  import { modal, onBackdrop } from '../modal'

  let {
    title,
    sections,
    labels,
    onClose,
    class: className = '',
  }: {
    /** "Document properties" */
    title: string
    sections: readonly DocumentPropertiesSection[]
    /** the buttons' names, in the host's language */
    labels: { ok: string; cancel: string; close: string }
    /** the dialog closes, after OK's commits or without any */
    onClose: () => void
    /** the host's own class on the dialog */
    class?: string
  } = $props()

  const uid = $props.id()

  function ok(): void {
    for (const section of sections) section.commit?.()
    onClose()
  }
</script>

<dialog
  use:modal={onClose}
  {@attach dialogFrameStyles}
  class="gladoffice-dialog gladoffice-form document-properties {className}"
  aria-modal="true"
  aria-labelledby="{uid}-title"
  tabindex="-1"
  data-document-properties
  onmousedown={(event) => {
    if (onBackdrop(event.currentTarget, event)) onClose()
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id="{uid}-title" class="gladoffice-dialog-title">{title}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={labels.close}
      onclick={onClose}
    ></button>
  </div>
  <div class="document-properties-sections">
    {#each sections as section (section.id)}
      <section
        class="document-properties-section"
        data-section={section.id}
        aria-labelledby="{uid}-{section.id}"
      >
        <h3 id="{uid}-{section.id}" class="document-properties-heading">{section.label}</h3>
        {@render section.content()}
      </section>
    {/each}
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" data-document-properties-cancel onclick={onClose}>{labels.cancel}</button>
    <button type="button" class="gladoffice-dialog-primary" data-document-properties-ok onclick={ok}
      >{labels.ok}</button
    >
  </div>
</dialog>

<style>
  .document-properties {
    width: min(480px, calc(100% - 32px));
    max-height: calc(100% - 32px);
    margin: auto;
    overflow: auto;
  }
  .document-properties-sections {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  .document-properties-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .document-properties-heading {
    margin: 0;
    font-size: var(--text-md);
    font-weight: 600;
  }
</style>
