<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    ArrowUpFromLine,
    Check,
    Circle,
    CircleDot,
    FlipVertical2,
    Grid2x2,
    Merge,
    PaintBucket,
    RefreshCw,
    SeparatorHorizontal,
    Slash,
    Spline,
    Square,
    SquareDashed,
    SquareDot,
    Trash2,
  } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { menuRowsKey } from '@gladoffice/ui/svelte/menu'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import NumberField from '../NumberField.svelte'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { uiLang, type Key } from '../i18n'
  import type { SelectMode } from './core'
  import { TOOLS, type EditSession, type Param, type ToolId } from './session.svelte'

  /**
   * Edit mode over the viewport (docs/spec/scene3d.md, Phase 2: modelling, Edit mode): the
   * notice for a primitive or a recipe, the select modes and the tool strip, a tool's
   * panel, the Delete menu, box select's rectangle and the status line.
   */
  let { session }: { session: EditSession } = $props()
  const uid = $props.id()
  const s = $derived(session)
  const c = $derived(session.c)

  const modes: { id: SelectMode; key: Key; shortcut: string; icon: typeof Square }[] = [
    { id: 'vertex', key: 'editVertex', shortcut: '1', icon: CircleDot },
    { id: 'edge', key: 'editEdge', shortcut: '2', icon: Slash },
    { id: 'face', key: 'editFace', shortcut: '3', icon: SquareDot },
  ]
  // Mac notation; tips show the platform's own modifier (Ctrl+B elsewhere), as the shell does
  const mod = (k: string) => `⌘${k}`
  const tools: { id: ToolId; shortcut?: string; icon: typeof Square }[] = [
    { id: 'extrude', shortcut: 'E', icon: ArrowUpFromLine },
    { id: 'inset', shortcut: 'I', icon: SquareDashed },
    { id: 'bevel', shortcut: mod('B'), icon: Spline },
    { id: 'loopCut', shortcut: mod('R'), icon: SeparatorHorizontal },
    { id: 'merge', shortcut: 'M', icon: Merge },
    { id: 'fill', shortcut: 'F', icon: PaintBucket },
    { id: 'subdivide', icon: Grid2x2 },
    { id: 'flip', icon: FlipVertical2 },
    { id: 'recalcNormals', icon: RefreshCw },
    { id: 'smooth', icon: Circle },
    { id: 'flat', icon: Square },
  ]
  const deletes: ToolId[] = ['deleteVertex', 'deleteEdge', 'deleteFace', 'dissolve']
  /** what had the focus when the Delete menu opened: its button, or the view after X */
  let opener: Element | null = null
  const tip = (key: Key, shortcut?: string) =>
    shortcut ? `${c.t(key)} (${platformShortcuts(shortcut, uiLang(c.lang))})` : c.t(key)
  const isNumber = (p: Param): p is Extract<Param, { step: number }> => 'step' in p
  const isChoice = (p: Param): p is Extract<Param, { options: unknown }> => 'options' in p

  /**
   * Enter applies and Escape cancels, also from the panel's fields; a closed Select is a field
   * (Enter applies, as on a native select, and opens no list), its open list's rows are not
   */
  function panelKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    const closedSelect =
      target.matches('[role="combobox"]') && target.getAttribute('aria-expanded') === 'false'
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      s.cancel()
    } else if (event.key === 'Enter' && (closedSelect || !target.closest('button'))) {
      event.preventDefault()
      event.stopPropagation()
      // the field takes its value first
      queueMicrotask(() => void s.apply())
    }
  }
</script>

{#if s.notice}
  <div class="s3-edit-notice" role="dialog" aria-label={c.t('editMesh')}>
    <p>{c.t(s.notice === 'recipe' ? 'editNoticeRecipe' : 'editNoticePrimitive')}</p>
    <div class="s3-edit-actions">
      <button type="button" class="s3-edit-primary" onclick={() => void s.proceed()}
        >{c.t('editMesh')}</button
      >
      <button type="button" class="s3-edit-button" onclick={() => c.leaveEditMode()}
        >{c.t('meshCancel')}</button
      >
    </div>
  </div>
{:else}
  <div class="s3-edit-strip" role="toolbar" aria-label={c.t('editTools')}>
    <div class="s3-edit-group" role="group" aria-label={c.t('editModes')}>
      {#each modes as m (m.id)}
        <button
          type="button"
          class="s3-edit-tool"
          aria-label={c.t(m.key)}
          title={tip(m.key, m.shortcut)}
          aria-pressed={s.mode === m.id}
          onclick={() => s.setMode(m.id)}><Icon icon={m.icon} size={16} /></button
        >
      {/each}
    </div>
    <span class="s3-edit-sep"></span>
    {#each tools as tool (tool.id)}
      <button
        type="button"
        class="s3-edit-tool"
        aria-label={c.t(TOOLS[tool.id].label)}
        title={tip(TOOLS[tool.id].label, tool.shortcut)}
        aria-pressed={s.panel?.id === tool.id}
        onclick={() => s.use(tool.id)}><Icon icon={tool.icon} size={16} /></button
      >
    {/each}
    <div class="s3-edit-menu-anchor">
      <button
        type="button"
        class="s3-edit-tool"
        aria-label={c.t('meshDelete')}
        title={tip('meshDelete', 'X')}
        aria-haspopup="menu"
        aria-expanded={s.deleting}
        onclick={() => (s.deleting = !s.deleting)}><Icon icon={Trash2} size={16} /></button
      >
      {#if s.deleting}
        <div
          class="s3-edit-menu"
          role="menu"
          tabindex="-1"
          aria-label={c.t('meshDelete')}
          onkeydown={(event) =>
            menuRowsKey(event, (refocus) => {
              s.deleting = false
              if (refocus) (opener as HTMLElement | null)?.focus()
            })}
          {@attach (node) => {
            opener = document.activeElement
            node.querySelector('button')?.focus()
          }}
        >
          {#each deletes as id (id)}
            <button type="button" role="menuitem" onclick={() => s.use(id)}
              >{c.t(TOOLS[id].label)}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    <span class="s3-edit-sep"></span>
    <button
      type="button"
      class="s3-edit-tool s3-edit-done"
      title={c.t('editDoneTip')}
      onclick={() => c.leaveEditMode()}
      ><Icon icon={Check} size={16} /><span>{c.t('editDone')}</span></button
    >
  </div>

  {#if s.panel}
    {@const panel = s.panel}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <section
      class="s3-edit-panel"
      role="group"
      aria-label={c.t(TOOLS[panel.id].label)}
      onkeydown={panelKey}
    >
      <h3>{c.t(TOOLS[panel.id].label)}</h3>
      {#each panel.params as p (p.name)}
        {#if isNumber(p)}
          <NumberField
            label={c.t(p.label)}
            value={p.value}
            step={p.step}
            min={p.min}
            max={p.max}
            integer={p.integer}
            onChange={(v) => s.setValue(p.name, v)}
            onEnd={() => {}}
          />
        {:else if isChoice(p)}
          <div class="s3-edit-field">
            <span id="{uid}-{p.name}">{c.t(p.label)}</span>
            <Select
              labelledby="{uid}-{p.name}"
              value={p.value}
              options={p.options.map((o) => ({ value: o.value, label: c.t(o.label) }))}
              onchange={(event) => s.setValue(p.name, event.currentTarget.value)}
            />
          </div>
        {:else}
          <label class="s3-edit-field s3-edit-check"
            ><input
              type="checkbox"
              checked={p.value as boolean}
              onchange={(event) => s.setValue(p.name, event.currentTarget.checked)}
            /><span>{c.t(p.label)}</span></label
          >
        {/if}
      {/each}
      {#if panel.error}
        <p class="s3-edit-error" role="alert">{panel.error}</p>
      {/if}
      <div class="s3-edit-actions">
        {#if panel.params.length}
          <button
            type="button"
            class="s3-edit-primary"
            disabled={Boolean(panel.error)}
            onclick={() => void s.apply()}>{c.t('meshApply')}</button
          >
          <button type="button" class="s3-edit-button" onclick={() => s.cancel()}
            >{c.t('meshCancel')}</button
          >
        {:else}
          <button type="button" class="s3-edit-button" onclick={() => s.cancel()}
            >{c.t('meshClose')}</button
          >
        {/if}
      </div>
    </section>
  {/if}

  {#if s.rect}
    <div
      class="s3-edit-rect"
      style:left="{Math.min(s.rect.x0, s.rect.x1)}px"
      style:top="{Math.min(s.rect.y0, s.rect.y1)}px"
      style:width="{Math.abs(s.rect.x1 - s.rect.x0)}px"
      style:height="{Math.abs(s.rect.y1 - s.rect.y0)}px"
    ></div>
  {/if}

  <div class="s3-edit-status" role="status">
    <span
      >{c.t('meshCounts', {
        sv: s.counts.selVerts,
        v: s.counts.verts,
        se: s.counts.selEdges,
        e: s.counts.edges,
        sf: s.counts.selFaces,
        f: s.counts.faces,
      })}</span
    >
    {#if s.parts > 1}
      <div class="s3-edit-field">
        <span id="{uid}-part">{c.t('meshPart')}</span>
        <Select
          labelledby="{uid}-part"
          value={s.part}
          options={Array.from({ length: s.parts }, (_, i) => ({ value: i, label: String(i + 1) }))}
          onchange={(event) => s.setPart(Number(event.currentTarget.value))}
        />
      </div>
    {/if}
  </div>
{/if}

<style>
  .s3-edit-strip {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    width: max-content;
    max-width: calc(100% - 16px);
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--chrome-bg);
    box-shadow: var(--shadow-menu);
  }
  .s3-edit-group {
    display: flex;
    gap: 2px;
  }
  .s3-edit-sep {
    width: 1px;
    height: 20px;
    margin: 0 2px;
    background: var(--border);
  }
  .s3-edit-tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 28px;
    min-width: 28px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .s3-edit-tool:hover {
    background: var(--bg-hover);
  }
  .s3-edit-tool[aria-pressed='true'] {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--s3-on-accent);
  }
  .s3-edit-tool:focus-visible,
  .s3-edit-button:focus-visible,
  .s3-edit-primary:focus-visible,
  .s3-edit-menu button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .s3-edit-menu-anchor {
    position: relative;
  }
  .s3-edit-menu {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 3;
    display: flex;
    flex-direction: column;
    min-width: 160px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .s3-edit-menu button {
    padding: 4px 8px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .s3-edit-menu button:hover {
    background: var(--bg-hover);
  }
  .s3-edit-panel,
  .s3-edit-notice {
    position: absolute;
    left: 8px;
    bottom: 40px;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 240px;
    max-width: calc(100% - 16px);
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--chrome-bg);
    color: var(--text);
    box-shadow: var(--shadow-menu);
  }
  .s3-edit-notice {
    top: 50%;
    bottom: auto;
    left: 50%;
    width: 320px;
    transform: translate(-50%, -50%);
  }
  .s3-edit-notice p,
  .s3-edit-panel h3 {
    margin: 0;
  }
  .s3-edit-panel h3 {
    font-size: inherit;
    font-weight: 600;
  }
  .s3-edit-field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: var(--text-secondary);
  }
  .s3-edit-check {
    justify-content: flex-start;
    cursor: pointer;
  }
  .s3-edit-check input {
    accent-color: var(--accent);
    cursor: pointer;
  }
  .s3-edit-error {
    margin: 0;
    color: var(--danger);
  }
  .s3-edit-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
  .s3-edit-button,
  .s3-edit-primary {
    padding: 4px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .s3-edit-button:hover {
    background: var(--bg-hover);
  }
  .s3-edit-primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--s3-on-accent);
  }
  .s3-edit-primary:hover {
    background: var(--accent-dark);
  }
  .s3-edit-rect {
    position: absolute;
    z-index: 1;
    border: 1px dashed var(--accent);
    pointer-events: none;
  }
  .s3-edit-status {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 4px 8px;
    border-top: 1px solid var(--border);
    background: var(--chrome-bg);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }
</style>
