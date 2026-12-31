<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Under the outline of a mind map or a flowchart, in the design editors and Docs
     (docs/spec/diagrams.md, Mermaid text): what of a pasted Mermaid text is left out, and the
     outline copied as Mermaid text. -->
<script lang="ts">
  import { copyText } from '@gladoffice/platform/error-report'
  import {
    diagramFromText,
    mermaidText,
    notUnderstood,
    type DiagramLayout,
  } from '@gladoffice/diagram-core'

  let {
    layout,
    text,
    valid,
    label,
  }: {
    layout: DiagramLayout
    /** the outline as typed now */
    text: string
    valid: boolean
    /** the interface's text for an English one */
    label: (english: string) => string
  } = $props()

  const left = $derived(notUnderstood(text))
  /** the text that was copied: a further change is not */
  let copied = $state<string>()

  async function copy() {
    const now = text
    if (await copyText(mermaidText(diagramFromText(layout, now)))) copied = now
  }
</script>

<div class="mermaid">
  <p>{label('Mermaid flowchart or mindmap text works here too.')}</p>
  <div role="status">
    {#if left.length}
      <p>{label('Left out of the Mermaid text:')}</p>
      <ul data-mermaid-left dir="ltr">
        {#each left as part (part)}<li>{part}</li>{/each}
      </ul>
    {/if}
  </div>
  <button type="button" disabled={!valid} data-command="diagram.copyMermaid" onclick={copy}
    >{label(copied === text ? 'Copied' : 'Copy as Mermaid')}</button
  >
</div>

<style>
  .mermaid {
    margin-top: 8px;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.4;
  }
  p {
    margin: 0 0 6px;
  }
  ul {
    max-height: 6em;
    margin: 0 0 6px;
    padding-inline-start: 18px;
    overflow: auto;
    color: var(--text);
    font-family: var(--font-mono);
  }
  button {
    padding: 4px 10px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
