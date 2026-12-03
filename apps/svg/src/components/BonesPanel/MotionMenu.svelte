<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { on } from 'svelte/events'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import type { MotionEntry } from '../../library/motion'
  import { ApplyMotionCommand } from '../../store/bone-commands'
  import { getEditor } from '../../store/editor.svelte'
  import { enterMode } from '../../store/mode'

  /**
   * The Bones panel's Motion menu (docs/spec/svg-asset-library.md, 11): the motions of the
   * document's standard rig for its view, or a pixel asset's clips (15); one applies at the
   * playhead as one undo step and shows the result in Animate mode.
   */
  let { motions }: { motions: MotionEntry[] } = $props()

  const editor = getEditor()
  const { t } = editor
  let open = $state<{ x: number; y: number } | null>(null)
  let trigger = $state<HTMLButtonElement>()
  let menu = $state<HTMLDivElement>()

  $effect(() => {
    if (!open) return
    const offPointer = onPressOutside(
      () => [menu, trigger],
      () => (open = null),
      {
        capture: false,
      },
    )
    const offKey = on(window, 'keydown', (event) => {
      if (event.key !== 'Escape') return
      open = null
      trigger?.focus()
    })
    return () => {
      offPointer()
      offKey()
    }
  })

  /** Out of the actions row, so its items take the menu look, not the row's buttons. */
  function portal(node: HTMLElement) {
    trigger?.closest('.bones-panel')?.append(node)
  }

  function toggle() {
    if (open) {
      open = null
      return
    }
    const box = trigger!.getBoundingClientRect()
    open = { x: box.left, y: box.bottom + 2 }
  }

  function apply(id: string) {
    open = null
    editor.document.execute(ApplyMotionCommand(id, editor.playback.currentTime))
    if (editor.mode.mode !== 'animate') enterMode(editor, 'animate')
  }
</script>

<button
  type="button"
  class="motion-menu-trigger"
  data-command="svg.bones.motion"
  aria-label={t('bones.motion')}
  aria-haspopup="menu"
  aria-expanded={open !== null}
  title={t('bones.motionHint')}
  style:margin-inline-end="var(--space-2)"
  bind:this={trigger}
  onclick={toggle}>{t('bones.motion')}</button
>
{#if open}
  <div
    class="layer-context-menu motion-menu"
    role="menu"
    aria-label={t('bones.motion')}
    bind:this={menu}
    {@attach portal}
    {@attach menuAt(open)}
  >
    {#each motions as { id, label } (id)}
      <button type="button" role="menuitem" data-motion={id} onclick={() => apply(id)}
        >{label ?? t(`bones.motion.${id}`)}</button
      >
    {/each}
  </div>
{/if}
