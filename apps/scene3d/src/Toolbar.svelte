<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    Blend,
    Box,
    Clapperboard,
    Film,
    Focus,
    Grid3x3,
    Image,
    Magnet,
    MousePointer2,
    Move,
    PanelLeft,
    PanelRight,
    Plus,
    Rotate3d,
    Scale3d,
    Video,
  } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { MODEL_ACCEPT, type SceneController, type Tool } from './controller.svelte'
  import {
    coreDoc,
    galleryList,
    loadAnim,
    loadGalleryRecipe,
    PRIMITIVE_SHAPES,
    type GalleryEntry,
    type Shading,
  } from './core'
  import type { Key } from './i18n'
  import Menu, { type MenuEntry } from './Menu.svelte'

  /** The toolbar in the File row (docs/spec/scene3d.md, The editor › Toolbar). */
  let { controller, narrow }: { controller: SceneController; narrow: boolean } = $props()
  const c = $derived(controller)

  let gallery = $state.raw<GalleryEntry[]>([])
  let rendering = false
  let galleryLoaded = false

  /** a gallery recipe's name: its key in the editor's strings, else its id */
  function recipeName(entry: GalleryEntry): string {
    return entry.nameKey in c.strings ? c.t(entry.nameKey as Key) : entry.id
  }

  function loadGallery() {
    if (galleryLoaded) return
    galleryLoaded = true
    void galleryList().then(
      (list) => (gallery = list),
      () => (galleryLoaded = false),
    )
  }

  async function addRecipe(entry: GalleryEntry) {
    try {
      await c.addRecipe(await loadGalleryRecipe(entry.id), recipeName(entry))
    } catch (error) {
      c.message = error instanceof Error ? error.message : String(error)
    }
  }

  function pickModels() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = MODEL_ACCEPT
    input.multiple = true
    input.onchange = async () => {
      const files = [...(input.files ?? [])]
      await c.addModels(
        await Promise.all(
          files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
        ),
      )
    }
    input.click()
  }

  async function openLibrary() {
    const { openLibrary } = await import('./library/browser')
    openLibrary(c, { at: () => c.view?.groundCenter() ?? [0, 0, 0] })
  }

  /** the Render image dialog's last settings, for this editor's session */
  const renderSettings = {}
  /** Render image: the dialog over the editor, its picture exported through the shell */
  async function renderPicture(event: MouseEvent) {
    const target = (event.currentTarget as HTMLElement).closest<HTMLElement>('.s3-editor')
    if (!target || rendering) return
    rendering = true
    try {
      const { openRenderDialog } = await import('./render/dialog')
      openRenderDialog({
        target,
        strings: c.strings,
        source: () => c.renderSource(),
        settings: renderSettings,
        onPicture: async (bytes, mimeType, extension) => {
          await c.exportPicture(bytes, mimeType, extension)
        },
        onClose: () => (rendering = false),
      })
    } catch (error) {
      rendering = false
      c.message = error instanceof Error ? error.message : String(error)
    }
  }

  /**
   * Export video (scene3d.md, Phase 2: video export): the dialog over the editor, loaded on
   * use, with the timeline's player (paused) or a player of its own; the video goes through
   * the shell's export.
   */
  let exporting = false
  async function exportVideo(event: MouseEvent) {
    const target = (event.currentTarget as HTMLElement).closest<HTMLElement>('.s3-editor')
    if (!target || exporting) return
    exporting = true
    try {
      const timeline = c.timeline?.state
      timeline?.pause()
      const own = timeline ? null : new (await loadAnim()).Player(coreDoc(c.doc))
      const { openVideoDialog } = await import('./video/dialog')
      openVideoDialog({
        target,
        strings: c.strings,
        source: () => c.renderSource(),
        player: timeline?.player ?? own!,
        fps: c.doc.describeAnimation().fps,
        onVideo: async (bytes, mimeType, extension) => {
          await c.exportPicture(bytes, mimeType, extension)
        },
        onBusy: c.onBusy,
        onClose: () => {
          own?.dispose()
          exporting = false
        },
      })
    } catch (error) {
      exporting = false
      c.message = error instanceof Error ? error.message : String(error)
    }
  }

  const addEntries = (): MenuEntry[] => [
    ...PRIMITIVE_SHAPES.map((shape, i) => ({
      heading: i === 0 ? c.t('shapes') : undefined,
      label: c.t(`shape_${shape}`),
      run: () => void c.addPrimitive(shape),
    })),
    ...(['directional', 'point', 'spot'] as const).map((light, i) => ({
      heading: i === 0 ? c.t('lights') : undefined,
      label: c.t(`light_${light}`),
      run: () => void c.addLight(light),
    })),
    { heading: c.t('cameras'), label: c.t('camera'), run: () => void c.addCamera() },
    ...(gallery.length
      ? gallery.map((entry, i) => ({
          heading: i === 0 ? c.t('parametric') : undefined,
          label: recipeName(entry),
          run: () => void addRecipe(entry),
        }))
      : [{ heading: c.t('parametric'), label: c.t('loading'), disabled: true }]),
    { heading: c.t('models'), label: c.t('modelFromFile'), run: pickModels },
    { label: c.t('modelLibrary'), run: () => void openLibrary() },
  ]

  const tools: { id: Tool; key: Key; shortcut: string; icon: typeof Move }[] = [
    { id: 'select', key: 'toolSelect', shortcut: 'Q', icon: MousePointer2 },
    { id: 'move', key: 'toolMove', shortcut: 'W', icon: Move },
    { id: 'rotate', key: 'toolRotate', shortcut: 'E', icon: Rotate3d },
    { id: 'scale', key: 'toolScale', shortcut: 'R', icon: Scale3d },
  ]
  const shadings: { id: Shading; key: Key }[] = [
    { id: 'solid', key: 'shadingSolid' },
    { id: 'wireframe', key: 'shadingWireframe' },
    { id: 'rendered', key: 'shadingRendered' },
  ]
  const viewEntries = (): MenuEntry[] => [
    { label: c.t('viewFront'), run: () => c.viewFrom('front') },
    { label: c.t('viewRight'), run: () => c.viewFrom('right') },
    { label: c.t('viewTop'), run: () => c.viewFrom('top') },
    { label: c.t('viewCamera'), run: () => c.viewFrom('camera') },
  ]
  const tip = (key: Key, shortcut?: string) => (shortcut ? `${c.t(key)} (${shortcut})` : c.t(key))
  // modelling (scene3d.md, Phase 2: modelling)
  const booleanEntries = (): MenuEntry[] =>
    (['union', 'subtract', 'intersect'] as const).map((mode) => ({
      label: c.t(`boolean_${mode}`),
      run: () => void c.boolean(mode),
    }))
</script>

<div class="s3-toolbar" role="toolbar" aria-label={c.t('toolbar')}>
  {#if narrow}
    <button
      type="button"
      class="s3-tool"
      aria-label={c.t('outliner')}
      title={c.t('outliner')}
      aria-pressed={c.drawer === 'outliner'}
      onclick={() => (c.drawer = c.drawer === 'outliner' ? null : 'outliner')}
      ><Icon icon={PanelLeft} size={16} /></button
    >
  {/if}
  <Menu label={c.t('add')} entries={addEntries} onOpen={loadGallery}>
    {#snippet button()}<Icon icon={Plus} size={16} /><span>{c.t('add')}</span>{/snippet}
  </Menu>
  <span class="s3-sep"></span>
  <div class="s3-group" role="group" aria-label={c.t('tools')}>
    {#each tools as tool (tool.id)}
      <button
        type="button"
        class="s3-tool"
        aria-label={c.t(tool.key)}
        title={tip(tool.key, c.editMode && tool.id === 'rotate' ? 'T' : tool.shortcut)}
        aria-pressed={c.tool === tool.id}
        data-tool={tool.id}
        onclick={() => c.setTool(tool.id)}><Icon icon={tool.icon} size={16} /></button
      >
    {/each}
  </div>
  <button
    type="button"
    class="s3-tool"
    aria-label={c.t('snapping')}
    title={c.t('snappingTip')}
    aria-pressed={c.snapping}
    onclick={() => c.toggleSnapping()}><Icon icon={Magnet} size={16} /></button
  >
  <button
    type="button"
    class="s3-tool"
    aria-label={c.t('editMesh')}
    title={tip('editMesh', 'Tab')}
    aria-pressed={Boolean(c.editMode)}
    onclick={() => void c.toggleEditMode()}><Icon icon={Box} size={16} /></button
  >
  <!-- always in its place, so the buttons after it do not move; off until two shapes are selected -->
  <Menu
    label={c.t('boolean')}
    tip={c.t('booleanTip')}
    entries={booleanEntries}
    disabled={!c.canBoolean || Boolean(c.editMode)}
  >
    {#snippet button()}<Icon icon={Blend} size={16} /><span>{c.t('boolean')}</span>{/snippet}
  </Menu>
  <span class="s3-sep"></span>
  <div class="s3-group" role="group" aria-label={c.t('shading')}>
    {#each shadings as shading (shading.id)}
      <button
        type="button"
        class="s3-tool s3-text"
        title={c.t(shading.key)}
        aria-pressed={c.shading === shading.id}
        onclick={() => c.setShading(shading.id)}>{c.t(shading.key)}</button
      >
    {/each}
  </div>
  <button
    type="button"
    class="s3-tool"
    aria-label={c.t('grid')}
    title={c.t('grid')}
    aria-pressed={c.grid}
    onclick={() => c.toggleGrid()}><Icon icon={Grid3x3} size={16} /></button
  >
  <Menu label={c.t('views')} entries={viewEntries}>
    {#snippet button()}<Icon icon={Video} size={16} /><span>{c.t('views')}</span>{/snippet}
  </Menu>
  <button
    type="button"
    class="s3-tool"
    aria-label={c.t('frameSelection')}
    title={tip('frameSelection', 'F')}
    onclick={() => c.frameSelection()}><Icon icon={Focus} size={16} /></button
  >
  <!-- the timeline under the viewport, loaded on its first open (scene3d.md, Timeline) -->
  <button
    type="button"
    class="s3-tool"
    aria-label={c.t('tlTimeline')}
    title={c.t('tlTimeline')}
    aria-pressed={c.timelineOpen}
    data-testid="s3-timeline"
    onclick={() => c.toggleTimeline()}><Icon icon={Film} size={16} /></button
  >
  <span class="s3-sep"></span>
  <button
    type="button"
    class="s3-tool s3-primary"
    title={c.t('renderPicture')}
    onclick={(event) => void renderPicture(event)}
    ><Icon icon={Image} size={16} /><span>{c.t('renderPicture')}</span></button
  >
  <button
    type="button"
    class="s3-tool"
    title={c.animated ? c.t('exportVideo') : c.t('exportVideoNone')}
    disabled={!c.animated}
    onclick={(event) => void exportVideo(event)}
    ><Icon icon={Clapperboard} size={16} /><span>{c.t('exportVideo')}</span></button
  >
  {#if narrow}
    <button
      type="button"
      class="s3-tool"
      aria-label={c.t('properties')}
      title={c.t('properties')}
      aria-pressed={c.drawer === 'properties'}
      onclick={() => (c.drawer = c.drawer === 'properties' ? null : 'properties')}
      ><Icon icon={PanelRight} size={16} /></button
    >
  {/if}
</div>

<style>
  /* one row at every width: a narrow window scrolls it sideways instead of wrapping it to
     four rows (its menus are fixed, so the scroll does not clip them) */
  .s3-toolbar {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px 4px;
    overflow-x: auto;
    scrollbar-width: thin;
  }
  .s3-toolbar > :global(*) {
    flex: none;
  }
  .s3-group {
    display: flex;
    gap: 2px;
  }
  .s3-sep {
    width: 1px;
    height: 20px;
    margin: 0 4px;
    background: var(--border);
  }
  .s3-toolbar :global(.s3-tool) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    min-width: 28px;
    justify-content: center;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .s3-toolbar :global(.s3-tool:hover) {
    background: var(--bg-hover);
  }
  .s3-toolbar :global(.s3-tool[aria-pressed='true']) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--s3-on-accent);
  }
  .s3-toolbar .s3-primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--s3-on-accent);
  }
  .s3-toolbar .s3-primary:hover {
    background: var(--accent-dark);
  }
</style>
