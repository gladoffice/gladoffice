<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Highlighter, MonitorOff, PenLine, Pointer } from 'lucide'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { ShowTools } from './tools.svelte'

  /**
   * The show's pen, highlighter, laser pointer and black screen buttons (docs/spec/editors.md, Slide
   * show tools), in the show's toolbar and in presenter view, each with its own look.
   */
  let {
    tools,
    button,
    pressed,
  }: {
    tools: ShowTools
    /** each button's classes */
    button: string
    /** the classes a pressed button adds */
    pressed: string
  } = $props()
</script>

{#each [{ tool: 'pen', icon: PenLine, label: t('Pen'), title: t('Pen (⌘P)') }, { tool: 'highlighter', icon: Highlighter, label: t('Highlighter'), title: t('Highlighter (⌘I)') }, { tool: 'laser', icon: Pointer, label: t('Laser pointer'), title: t('Laser pointer (⌘L)') }] as const as b (b.tool)}
  <button
    type="button"
    aria-label={b.label}
    title={b.title}
    aria-pressed={tools.tool === b.tool}
    onclick={() => tools.use(b.tool)}
    class="{button} {tools.tool === b.tool ? pressed : ''}"
  >
    <Icon icon={b.icon} size={16} />
  </button>
{/each}
<button
  type="button"
  aria-label={t('Black screen')}
  title={t('Black screen (B)')}
  aria-pressed={tools.screen === 'black'}
  onclick={() => tools.toggleScreen('black')}
  class="{button} {tools.screen === 'black' ? pressed : ''}"
>
  <Icon icon={MonitorOff} size={16} />
</button>
