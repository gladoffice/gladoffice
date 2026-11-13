<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /** An opening file's step with Cancel, before the editor mounts (docs/spec/audio.md, Long actions). */
  let { label, cancel, onCancel }: { label: string; cancel: string; onCancel: () => void } =
    $props()
</script>

<div class="au-opening">
  <span class="au-status" role="status">{label}</span>
  <button type="button" class="au-button" onclick={onCancel}>{cancel}</button>
</div>

<style>
  .au-opening {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: var(--bg-content);
    color: var(--text);
    font-family: var(--font-ui);
  }
  .au-status {
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .au-button {
    min-height: 28px;
    padding: 4px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  @media (pointer: coarse) {
    .au-button {
      min-height: 44px;
    }
  }
</style>
