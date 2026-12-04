<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import type { ToolName } from '../../store/editor.svelte'
  import type { IconName } from '../Icon.svelte'

  /** the drawing tools, top first; Hand and Zoom are in the zoom bar (CanvasStage.svelte;
   *  docs/spec/svg-editor.md, Zoom); the command search reads them too (src/command-search.ts) */
  export const tools = [
    {
      name: 'select',
      labelKey: 'tool.select',
      icon: 'select',
      shortcutKey: 'shortcuts.keys.select',
    },
    { name: 'node', labelKey: 'tool.node', icon: 'node', shortcutKey: 'shortcuts.keys.node' },
    {
      name: 'rect',
      labelKey: 'tool.rectangle',
      icon: 'rect',
      shortcutKey: 'shortcuts.keys.rectangle',
    },
    {
      name: 'ellipse',
      labelKey: 'tool.ellipse',
      icon: 'ellipse',
      shortcutKey: 'shortcuts.keys.ellipse',
    },
    { name: 'line', labelKey: 'tool.line', icon: 'line', shortcutKey: 'shortcuts.keys.line' },
    {
      name: 'polygon',
      labelKey: 'tool.polygon',
      icon: 'polygon',
      shortcutKey: 'shortcuts.keys.polygon',
    },
    { name: 'pen', labelKey: 'tool.pen', icon: 'pen', shortcutKey: 'shortcuts.keys.pen' },
    { name: 'text', labelKey: 'tool.text', icon: 'text', shortcutKey: 'shortcuts.keys.text' },
    { name: 'bone', labelKey: 'bones.tool', icon: 'bone', shortcutKey: 'bones.toolKey' },
  ] satisfies Array<{ name: ToolName; labelKey: string; icon: IconName; shortcutKey: string }>
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import Icon from '../Icon.svelte'
  import ShapesTool from './ShapesTool.svelte'
  import { menuBarStyles } from '@gladoffice/ui/menu-bar-styles'
  const editor = getEditor()
  const { t } = editor

  const active = $derived(editor.tool.active)
  // The Bone tool draws the setup pose: Design mode only (docs/spec/svg-bones.md, Editing).
  const animate = $derived(editor.mode.mode !== 'design')
</script>

<aside class="toolbar" aria-label={t('toolbar.label')} {@attach menuBarStyles}>
  {#each tools as tool (tool.name)}
    <div>
      <button
        class={['tool-button gladoffice-tool-button', active === tool.name && 'is-active']}
        type="button"
        data-command="svg.tool.{tool.name}"
        aria-label={t(tool.labelKey)}
        disabled={tool.name === 'bone' && animate}
        title={t(tool.name === 'bone' && animate ? 'bones.toolDesignOnly' : 'tool.tooltip', {
          tool: t(tool.labelKey),
          shortcut: t(tool.shortcutKey),
        })}
        onclick={() => editor.tool.setTool(tool.name)}
        ><Icon name={tool.icon} /><span class="tool-shortcut" aria-hidden="true"
          >{t(tool.shortcutKey)}</span
        ></button
      >
    </div>
    <!-- Basic shapes after Line: a flyout of the gallery (docs/spec/svg-editor.md) -->
    {#if tool.name === 'line'}<ShapesTool />{/if}
  {/each}
</aside>
