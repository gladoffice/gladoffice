<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * Save As MP3 or Ogg Opus: the bitrate, asked after the shell's type chooser, as the
   * image editor asks its quality (docs/spec/audio.md, Formats). `done(null)` on Cancel.
   */
  let {
    title,
    label,
    choices,
    value,
    save,
    cancel,
    close,
    done,
  }: {
    title: string
    label: string
    /** kbit/s and their labels */
    choices: { kbps: number; text: string }[]
    value: number
    save: string
    cancel: string
    /** the ×'s name */
    close: string
    done: (kbps: number | null) => void
  } = $props()

  let chosen = $state(untrack(() => value))
  /** the shared Select, focused on open */
  let select: { focus(options?: FocusOptions): void }

  onMount(() => select.focus())

  function keydown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    wrapTab(event.currentTarget, event)
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      done(null)
    }
  }
</script>

<div class="au-backdrop">
  <div
    class="au-dialog gladoffice-dialog gladoffice-form"
    role="dialog"
    aria-modal="true"
    aria-labelledby="au-bitrate-title"
    tabindex="-1"
    onkeydown={keydown}
  >
    <form
      onsubmit={(event) => {
        event.preventDefault()
        done(chosen)
      }}
    >
      <div class="gladoffice-dialog-header">
        <h2 class="gladoffice-dialog-title" id="au-bitrate-title">{title}</h2>
        <button
          data-close
          type="button"
          class="gladoffice-dialog-close"
          aria-label={close}
          onclick={() => done(null)}
        ></button>
      </div>
      <div class="au-field">
        <span id="au-bitrate-label">{label}</span>
        <Select
          bind:this={select}
          bind:value={chosen}
          labelledby="au-bitrate-label"
          class="au-bitrate"
          options={choices.map((choice) => ({ value: choice.kbps, label: choice.text }))}
        />
      </div>
      <div class="gladoffice-dialog-actions">
        <button type="button" onclick={() => done(null)}>{cancel}</button>
        <button type="submit" class="gladoffice-dialog-primary" data-au-bitrate-save>{save}</button>
      </div>
    </form>
  </div>
</div>

<style>
  .au-backdrop {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--color-bg-overlay);
    z-index: 10;
  }
  .au-dialog {
    min-width: 280px;
  }
  .au-field {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: var(--text-sm);
  }
  @media (pointer: coarse) {
    .au-field :global(.au-bitrate) {
      min-height: 44px;
    }
  }
</style>
