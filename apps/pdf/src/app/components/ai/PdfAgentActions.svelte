<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { AgentPanelLaunchPreset } from '@gladoffice/ai-web/agent-panel-launch';
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load';
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss';
  // Ask AI on a selection and its Suggested prompts (docs/spec/pdf-ai-entry.md); the
  // whole-document prompts are also the agent dock's chips (shell.md, Agent dock)
  let {
    lang,
    ask,
    presetsLabel,
    presets,
    hasSelection,
    canModify,
    canFillForms,
    onPrepare,
    onAction,
  }: {
    lang: string;
    ask: string;
    presetsLabel: string;
    presets: readonly AgentPanelLaunchPreset[];
    hasSelection: boolean;
    canModify: boolean;
    canFillForms: boolean;
    onPrepare(): void;
    onAction(action: { intent: 'compose' | 'send-preset'; presetId?: string }): void;
  } = $props();
  const markModule = loadAiMark();
  let root: HTMLDivElement;
  let menu: HTMLDetailsElement;
  let trigger: HTMLButtonElement;
  function prepare(event: PointerEvent) {
    event.stopPropagation();
    if (event.button !== 0) return;
    // Selection is already frozen; do not move native focus before preparing dispatch.
    event.preventDefault();
    onPrepare();
  }
  function activate(event: MouseEvent, presetId?: string) {
    event.stopPropagation();
    if (menu) menu.open = false;
    onAction(presetId ? { intent: 'send-preset', presetId } : { intent: 'compose' });
  }
  function keydown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === 'Enter' || event.key === ' ') onPrepare();
    if (event.key === 'Escape' && menu?.open) {
      event.preventDefault();
      menu.open = false;
      trigger.focus();
    }
  }
  $effect(() =>
    onPressOutside(
      () => root,
      () => {
        if (menu && root) menu.open = false;
      },
      { capture: false },
    ),
  );
</script>

<!-- the decorative AI mark, loaded apart from the controls: its width is held while it loads,
     and a failed load leaves the controls without it (ai.md, The AI mark) -->
{#snippet aiMark()}{#await markModule}<span
      style="display:inline-block;width:14px"
      aria-hidden="true"
    ></span>{:then { default: AiMark }}<AiMark {lang} />{:catch}{/await}{/snippet}

<div
  bind:this={root}
  class="pdf-ai-actions"
  role="group"
  aria-label={ask}
  data-testid="pdf-ai-selection"
  {lang}
>
  <button
    bind:this={trigger}
    type="button"
    onkeydown={keydown}
    onpointerdown={prepare}
    onclick={(event) => activate(event)}>{ask}{@render aiMark()}</button
  >
  <details bind:this={menu}>
    <summary
      onkeydown={keydown}
      onpointerdown={(event) => event.stopPropagation()}
      onclick={(event) => event.stopPropagation()}>{presetsLabel}</summary
    >
    <div class="presets">
      {#each presets.filter((preset) => !preset.requiresSelection || hasSelection) as preset (preset.id)}
        <button
          type="button"
          onkeydown={keydown}
          data-testid={`pdf-ai-preset-${preset.id}`}
          disabled={((preset.id === 'pdf.rewrite' || preset.id === 'pdf.redact') && !canModify) ||
            (preset.id === 'pdf.fill-form' && !canFillForms)}
          onpointerdown={prepare}
          onclick={(event) => activate(event, preset.id)}
          >{preset.label}{@render aiMark()}</button
        >
      {/each}
    </div>
  </details>
</div>

<style>
  .pdf-ai-actions {
    position: relative;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1);
    color: var(--text);
    background: var(--surface);
    font: var(--text-sm) var(--font-ui);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    max-width: 100%;
    box-shadow: var(--shadow-menu);
  }
  button,
  summary {
    color: var(--text);
    background: var(--surface);
    font: inherit;
    border: 0;
    border-radius: var(--radius-sm);
    padding: var(--space-1) var(--space-2);
    cursor: pointer;
  }
  button:hover:not(:disabled),
  summary:hover {
    background: var(--hover);
  }
  summary {
    white-space: nowrap;
  }
  .presets {
    position: absolute;
    inset-block-start: 100%;
    inset-inline-end: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    width: max-content;
    max-width: min(20rem, 80vw);
    max-height: min(24rem, 65vh);
    overflow: auto;
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .presets button {
    text-align: start;
  }
</style>
