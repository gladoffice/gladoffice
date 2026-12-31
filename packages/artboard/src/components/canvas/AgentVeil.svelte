<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'

  /** Over the canvas while the AI's edits run (docs/spec/agent-editors.md, The veil). */
  let { stop }: { stop: () => void } = $props()

  // a live region is announced when its text changes, not when it appears with text in it
  let said = $state('')
  $effect(() => {
    const frame = requestAnimationFrame(() => (said = t('AI is editing…')))
    return () => cancelAnimationFrame(frame)
  })

  /** the canvas still scrolls with a finger or the middle button, and with the wheel */
  const pans = (e: PointerEvent) =>
    (e.pointerType === 'touch' || e.button === 1) && !ui.pen && !ui.drawShape
  const keep = (e: Event) => {
    // no press takes the focus from where the user types
    e.preventDefault()
    e.stopPropagation()
  }
  /**
   * Listeners of the element's own: the canvas has some too, which would hear a press before
   * Svelte's handlers, all called at the root, could keep it.
   */
  const keepsCanvas = (veil: HTMLElement) => {
    const down = (e: PointerEvent) => {
      if (e.target !== veil || !pans(e)) keep(e)
    }
    veil.addEventListener('pointerdown', down)
    for (const type of ['dblclick', 'contextmenu', 'dragover', 'drop'])
      veil.addEventListener(type, keep)
  }
  const press = (e: MouseEvent & { currentTarget: HTMLButtonElement }) => {
    const button = e.currentTarget
    // pressed with the keyboard: the focus goes on from the canvas, not from the page's top
    if (button === document.activeElement)
      button.closest<HTMLElement>('.artboard-viewport')?.focus({ preventScroll: true })
    stop()
  }
</script>

<div
  class="agent-veil"
  data-agent-veil
  role="presentation"
  {@attach keepsCanvas}
  onmousedown={(e) => e.preventDefault()}
>
  <div class="agent-veil-note">
    <span role="status">{said}</span>
    <button type="button" data-agent-veil-stop onclick={press}>{t('Stop')}</button>
  </div>
</div>

<style>
  .agent-veil {
    position: absolute;
    inset: 0;
    z-index: 15;
    background: color-mix(in srgb, var(--surface) 45%, transparent);
    cursor: progress;
  }
  .agent-veil-note {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 6px 6px 6px 14px;
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-menu);
    font-size: var(--text-md);
    white-space: nowrap;
    cursor: default;
  }
  button {
    min-height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius-md);
    background: var(--bg-hover-strong);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  button:hover {
    background: var(--bg-selected);
  }
  @media (pointer: coarse) {
    button {
      min-height: 44px;
    }
  }
</style>
