<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { format } from '@gladoffice/i18n'
  import { copyText } from '@gladoffice/platform/error-report'
  import { modal } from '@gladoffice/ui/modal'
  import type { AgentPanelStrings } from './agent-panel-strings'
  import { startCountdown } from './copy-prompt'

  /**
   * The copied prompt (docs/spec/ai-copy-prompt.md, decision 2): the whole prompt to edit or
   * copy again, and a five-second countdown that closes it, stopped for good by any touch.
   */
  let {
    prompt,
    strings,
    copy = (text: string) => copyText(text),
  }: {
    prompt: { id: number; text: string; copied: boolean }
    strings: AgentPanelStrings
    copy?: (text: string) => Promise<boolean>
  } = $props()
  // svelte-ignore state_referenced_locally
  let text = $state(prompt.text)
  // svelte-ignore state_referenced_locally
  let copied = $state(prompt.copied)
  let open = $state(true)
  /** Seconds left; null once stopped (or never started after a failed copy). */
  let left = $state<number | null>(null)
  let countdown: { stop(): void } | undefined
  const id = $props.id()

  const stop = () => {
    countdown?.stop()
    countdown = undefined
    left = null
  }
  /**
   * Focusing or selecting in the text area is a pointer press or a key in the dialog: the
   * browser's own focus and select events (the dialog's first focus, a value set) are not.
   * Captured: the modal stops Tab and Escape at the dialog before a bubbling handler.
   * The browser sends a pointer move without moving when the dialog opens under a still
   * pointer: only a move away from the first position seen counts as the user's hover.
   */
  let pointer: { x: number; y: number } | null = null
  const moved = (event: PointerEvent) => {
    if (!pointer) pointer = { x: event.clientX, y: event.clientY }
    else if (event.clientX !== pointer.x || event.clientY !== pointer.y) stop()
  }
  const close = () => {
    stop()
    open = false
  }
  onMount(() => {
    if (copied) countdown = startCountdown({ onTick: (seconds) => (left = seconds), onDone: close })
    return stop
  })
  const copyAgain = async () => {
    stop()
    copied = await copy(text).catch(() => false)
  }
</script>

{#if open}
  <dialog
    class="copy-prompt gladoffice-dialog"
    aria-labelledby="{id}-title"
    use:modal={{ onClose: close }}
    onpointermove={moved}
    onpointerdowncapture={stop}
    onkeydowncapture={stop}
  >
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id="{id}-title">{strings.copyPromptTitle}</h2>
    </div>
    <p class="copy-prompt-status" role="status">
      {copied ? strings.copyPromptCopied : strings.copyPromptFailed}
    </p>
    {#if left !== null}
      <p class="copy-prompt-countdown">{format(strings.copyPromptCountdown, { seconds: left })}</p>
    {/if}
    <label class="copy-prompt-label" for="{id}-text">{strings.copyPromptText}</label>
    <textarea
      id="{id}-text"
      class="copy-prompt-text"
      dir="ltr"
      spellcheck="false"
      rows="12"
      bind:value={text}></textarea>
    <div class="gladoffice-dialog-actions">
      <button type="button" class="copy-prompt-copy" onclick={copyAgain}
        >{strings.copyPromptAgain}</button
      >
      <button
        type="button"
        class="copy-prompt-close gladoffice-dialog-primary"
        data-autofocus
        onclick={close}>{strings.copyPromptClose}</button
      >
    </div>
  </dialog>
{/if}

<style>
  .copy-prompt {
    width: 640px;
  }
  .copy-prompt-status,
  .copy-prompt-countdown {
    margin: 0 0 8px;
  }
  .copy-prompt-countdown {
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .copy-prompt-label {
    display: block;
    margin: 12px 0 4px;
    font-weight: 500;
  }
  .copy-prompt-text {
    box-sizing: border-box;
    display: block;
    width: 100%;
    resize: vertical;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  .copy-prompt button {
    cursor: pointer;
  }
</style>
